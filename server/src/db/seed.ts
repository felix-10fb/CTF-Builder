import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { DatabaseClient, initDatabase } from './client.js';
import { runMigrations } from './migrate.js';
import { hashPassword } from '../lib/auth.js';
import { generateSalt, hashFlag } from '../lib/flags.js';
import { saveSafeAttachmentBuffer } from '../lib/uploads.js';
import { initCache } from '../cache/redis.js';
import { rebuildEventLeaderboard } from '../cache/leaderboard.js';

function deterministicUuid(seedKey: string): string {
  const bytes = crypto.createHash('sha256').update(`ctf-builder:${seedKey}`).digest().subarray(0, 16);
  // Set RFC 4122 v4 variant/version bits so UUID is strictly valid
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function caesarEncrypt(text: string, shift: number): string {
  return [...text]
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 65 && code <= 90) {
        return String.fromCharCode(((code - 65 + shift) % 26) + 65);
      }
      if (code >= 97 && code <= 122) {
        return String.fromCharCode(((code - 97 + shift) % 26) + 97);
      }
      return ch;
    })
    .join('');
}

function buildUdpIpv4PacketBuffer(srcIp: [number, number, number, number], dstIp: [number, number, number, number], srcPort: number, dstPort: number, payload: Buffer): Buffer {
  // Ethernet header (14 bytes)
  const eth = Buffer.alloc(14);
  Buffer.from([0x02, 0x42, 0xac, 0x11, 0x00, 0x02]).copy(eth, 0); // dst MAC
  Buffer.from([0x02, 0x42, 0xac, 0x11, 0x00, 0x01]).copy(eth, 6); // src MAC
  eth.writeUInt16BE(0x0800, 12); // EtherType IPv4

  // UDP header (8 bytes)
  const udpLen = 8 + payload.length;
  const udp = Buffer.alloc(8);
  udp.writeUInt16BE(srcPort, 0);
  udp.writeUInt16BE(dstPort, 2);
  udp.writeUInt16BE(udpLen, 4);
  udp.writeUInt16BE(0, 6); // checksum optional for IPv4

  // IPv4 header (20 bytes)
  const ipTotalLen = 20 + udpLen;
  const ip = Buffer.alloc(20);
  ip[0] = 0x45; // v4, IHL=5
  ip[1] = 0x00;
  ip.writeUInt16BE(ipTotalLen, 2);
  ip.writeUInt16BE(0x1337, 4);
  ip.writeUInt16BE(0x4000, 6); // DF
  ip[8] = 64; // TTL
  ip[9] = 17; // UDP
  ip.writeUInt16BE(0, 10);
  Buffer.from(srcIp).copy(ip, 12);
  Buffer.from(dstIp).copy(ip, 16);

  // IPv4 header checksum
  let sum = 0;
  for (let i = 0; i < 20; i += 2) {
    sum += ip.readUInt16BE(i);
  }
  while (sum >> 16) {
    sum = (sum & 0xffff) + (sum >> 16);
  }
  ip.writeUInt16BE(~sum & 0xffff, 10);

  return Buffer.concat([eth, ip, udp, payload]);
}

function buildDemoPcap(flag: string): Buffer {
  // Global libpcap header (24 bytes, little-endian)
  const globalHdr = Buffer.alloc(24);
  globalHdr.writeUInt32LE(0xa1b2c3d4, 0); // magic
  globalHdr.writeUInt16LE(2, 4); // major
  globalHdr.writeUInt16LE(4, 6); // minor
  globalHdr.writeInt32LE(0, 8); // thiszone
  globalHdr.writeUInt32LE(0, 12); // sigfigs
  globalHdr.writeUInt32LE(65535, 16); // snaplen
  globalHdr.writeUInt32LE(1, 20); // LINKTYPE_ETHERNET

  const baseSec = 1765000000;
  const frames: Array<{ tsOffset: number; payload: string; srcPort: number; dstPort: number }> = [
    { tsOffset: 1, srcPort: 41001, dstPort: 9000, payload: 'MEDBAY_SCANNER heartbeat=ok oxygen=98.4% status=nominal' },
    { tsOffset: 3, srcPort: 41002, dstPort: 9000, payload: 'BIO_CACHE sync=crew_roster checksum=94f1c2e0' },
    { tsOffset: 6, srcPort: 51337, dstPort: 4444, payload: `EXFIL_STREAM seq=1 data=${flag.slice(0, 11)}\n` },
    { tsOffset: 8, srcPort: 41003, dstPort: 9000, payload: 'MEDBAY_SCANNER heartbeat=ok temp=21.2C status=nominal\n' },
    { tsOffset: 11, srcPort: 51337, dstPort: 4444, payload: `EXFIL_STREAM seq=2 data=${flag.slice(11)}\n` },
    { tsOffset: 14, srcPort: 41004, dstPort: 9000, payload: 'MEDBAY_SCANNER calibration=complete' },
  ];

  const chunks: Buffer[] = [globalHdr];
  for (const frame of frames) {
    const packet = buildUdpIpv4PacketBuffer(
      [10, 42, 7, 15],
      [10, 42, 7, 99],
      frame.srcPort,
      frame.dstPort,
      Buffer.from(frame.payload, 'utf8'),
    );
    const pktHdr = Buffer.alloc(16);
    pktHdr.writeUInt32LE(baseSec + frame.tsOffset, 0);
    pktHdr.writeUInt32LE(250000, 4);
    pktHdr.writeUInt32LE(packet.length, 8);
    pktHdr.writeUInt32LE(packet.length, 12);
    chunks.push(pktHdr, packet);
  }

  return Buffer.concat(chunks);
}

export async function seedDatabase(db: DatabaseClient, options: { force?: boolean } = {}): Promise<{ seeded: boolean }> {
  const demoEventId = deterministicUuid('event:demo-skeld');
  const upcomingEventId = deterministicUuid('event:upcoming-polus');

  const existing = await db.query<{ id: string }>('SELECT id FROM events WHERE id = $1', [demoEventId]);
  if (existing.rows.length > 0 && !options.force) {
    return { seeded: false };
  }

  if (options.force) {
    await db.query('DELETE FROM events WHERE id IN ($1, $2)', [demoEventId, upcomingEventId]);
  }

  const now = Date.now();
  const demoStart = new Date(now - 4 * 60 * 60 * 1000).toISOString();
  const demoEnd = new Date(now + 48 * 60 * 60 * 1000).toISOString();
  const upcomingStart = new Date(now + 48 * 60 * 60 * 1000).toISOString();
  const upcomingEnd = new Date(now + 96 * 60 * 60 * 1000).toISOString();

  // Users
  const users = [
    {
      id: deterministicUuid('user:admin'),
      username: 'Commander',
      email: config.seed.adminEmail,
      password: config.seed.adminPassword,
      role: 'admin',
      suitColor: 'yellow',
    },
    {
      id: deterministicUuid('user:player1'),
      username: 'RedVisor',
      email: config.seed.player1Email,
      password: config.seed.player1Password,
      role: 'participant',
      suitColor: 'red',
    },
    {
      id: deterministicUuid('user:player2'),
      username: 'CyanPulse',
      email: config.seed.player2Email,
      password: config.seed.player2Password,
      role: 'participant',
      suitColor: 'cyan',
    },
    {
      id: deterministicUuid('user:lime'),
      username: 'LimeByte',
      email: 'lime@ctfbuilder.dev',
      password: config.seed.player1Password,
      role: 'participant',
      suitColor: 'lime',
    },
    {
      id: deterministicUuid('user:purple'),
      username: 'PurpleHex',
      email: 'purple@ctfbuilder.dev',
      password: config.seed.player1Password,
      role: 'participant',
      suitColor: 'purple',
    },
    {
      id: deterministicUuid('user:orange'),
      username: 'OrangeSpark',
      email: 'orange@ctfbuilder.dev',
      password: config.seed.player1Password,
      role: 'participant',
      suitColor: 'orange',
    },
    {
      id: deterministicUuid('user:pink'),
      username: 'PinkTrace',
      email: 'pink@ctfbuilder.dev',
      password: config.seed.player1Password,
      role: 'participant',
      suitColor: 'pink',
    },
  ] as const;

  for (const u of users) {
    await db.query(
      `INSERT INTO users (id, username, email, password_hash, role, suit_color)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (email) DO UPDATE SET
         username = EXCLUDED.username,
         password_hash = EXCLUDED.password_hash,
         role = EXCLUDED.role,
         suit_color = EXCLUDED.suit_color`,
      [u.id, u.username, u.email.toLowerCase(), hashPassword(u.password), u.role, u.suitColor],
    );
  }

  const adminId = users[0].id;

  // Demo Event (LIVE)
  await db.query(
    `INSERT INTO events (id, slug, name, tagline, description, start_time, end_time, is_published, scoring_mode, theme_color, banner_motif, max_team_size, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       start_time = EXCLUDED.start_time,
       end_time = EXCLUDED.end_time,
       is_published = EXCLUDED.is_published`,
    [
      demoEventId,
      'demo-event',
      'Skeld Breach: Sector 7',
      'Stabilize ship telemetry, audit rogue comms, and capture all five sector flags.',
      'Welcome aboard **Sector 7**. Unknown actors tampered with the ship navigation console, leaked encrypted distress packets, and exfiltrated data out of MedBay.\n\nWork solo or coordinate with your crew—every verified flag capture shares points across your team and updates the live bridge leaderboard in real time.',
      demoStart,
      demoEnd,
      true,
      'dynamic',
      '#5CE1E6',
      'skeld',
      4,
      adminId,
    ],
  );

  // Upcoming Sample Event (for testing timing enforcement)
  await db.query(
    `INSERT INTO events (id, slug, name, tagline, description, start_time, end_time, is_published, scoring_mode, theme_color, banner_motif, max_team_size, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (id) DO NOTHING`,
    [
      upcomingEventId,
      'polus-reactor-siege',
      'Polus Reactor Siege',
      'High-stakes binary and cryptography drill scheduled for next orbit.',
      'Mission briefings and challenge tasks unlock automatically at T-00:00:00. Form your crew in advance.',
      upcomingStart,
      upcomingEnd,
      true,
      'dynamic',
      '#FF6B6B',
      'polus',
      4,
      adminId,
    ],
  );

  // Hidden pre-staged challenge inside upcoming event (must NOT leak before start_time!)
  const upcomingChalSalt = generateSalt();
  await db.query(
    `INSERT INTO challenges (id, event_id, title, description, category, difficulty, base_points, min_points, decay, flag_mode, flag_salt, flag_hash, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'static', $10, $11, TRUE)
     ON CONFLICT (id) DO NOTHING`,
    [
      deterministicUuid('chal:upcoming-1'),
      upcomingEventId,
      'Classified Reactor Core',
      'Locked until Polus Reactor Siege launch window.',
      'Pwn',
      'Hard',
      500,
      150,
      10,
      upcomingChalSalt,
      hashFlag('CTF{polus_locked_prelaunch_flag}', upcomingChalSalt),
    ],
  );

  // 5 Playable Challenges in Demo Event (Web x2, Crypto x2, Forensics x1)
  const flags = {
    web1: 'CTF{airlock_c0mms_r3c0very}',
    web2: 'CTF{c4pt41n_cl34r4nc3_gr4nt3d}',
    crypto1: 'CTF{v1s0r_ch4nn3l_s3cur3d}',
    crypto2: 'CTF{n3v3r_r3us3_0tp_k3ys}',
    forensics1: 'CTF{m3db4y_p4ck3t_hunt3r}',
  };

  const challengeSpecs = [
    {
      id: deterministicUuid('chal:demo-1'),
      title: 'Airlock Beacon',
      category: 'Web',
      difficulty: 'Easy',
      basePoints: 150,
      minPoints: 50,
      decay: 10,
      flag: flags.web1,
      description: `### Sector Briefing: Comms Bay

Our orbital airlock telemetry service is broadcasting status pings from the live endpoint:

- Target URL: \`/sandbox/airlock-beacon\`
- Offline capture attached: \`beacon_capture.http\`

Engineering reports that a legacy debug header was left enabled on the HTTP response. Inspect the response headers, decode the Base64 token in \`X-Airlock-Token\`, and submit the recovered \`CTF{...}\` flag.`,
    },
    {
      id: deterministicUuid('chal:demo-2'),
      title: 'Nav-Console Cookie Forgery',
      category: 'Web',
      difficulty: 'Medium',
      basePoints: 300,
      minPoints: 100,
      decay: 10,
      flag: flags.web2,
      description: `### Sector Briefing: Navigation Bridge

The ship's navigation bridge trusts an unsigned Base64-encoded JSON crew badge when unlocking the Captain's Vault.

- Issue a cadet badge at \`GET /sandbox/nav-console\`
- Vault endpoint: \`GET /sandbox/nav-console/vault?badge=<base64_badge>\`

Inspect the decoded JSON structure in \`nav_console_notes.md\`, craft a badge claiming \`"role": "captain"\` with \`"clearance": 9\`, Base64-encode it, and query the vault endpoint to retrieve the flag.`,
    },
    {
      id: deterministicUuid('chal:demo-3'),
      title: 'Distress Cipher Alpha',
      category: 'Crypto',
      difficulty: 'Easy',
      basePoints: 200,
      minPoints: 75,
      decay: 10,
      flag: flags.crypto1,
      description: `### Sector Briefing: Navigation Core

A crewmate transmitted an emergency distress beacon using a two-stage classical obfuscation pipeline:

1. Letter characters (\`A-Z\`, \`a-z\`) were shifted forward by **+7** (Caesar cipher; digits, underscores, and braces unchanged).
2. The shifted string was **Hex-encoded**.

Download \`distress_transmission.txt\`, reverse the Hex encoding, shift letters back by **-7**, and submit the flag.`,
    },
    {
      id: deterministicUuid('chal:demo-4'),
      title: 'Reactor Key Reuse',
      category: 'Crypto',
      difficulty: 'Hard',
      basePoints: 450,
      minPoints: 150,
      decay: 10,
      flag: flags.crypto2,
      description: `### Sector Briefing: Reactor Telemetry

Two reactor packets in \`reactor_packets.json\` were encrypted with a stream cipher using the **exact same keystream** ($C_1 = P_1 \\oplus K$, $C_2 = P_2 \\oplus K$).

We know the exact ASCII plaintext of Packet 1:

\`\`\`text
SKELD_TELEMETRY_V2|STATUS=NOMINAL|CORE_TEMP=318K
\`\`\`

Since $C_1 \\oplus C_2 = P_1 \\oplus P_2$, XOR the two hex ciphertexts with the known plaintext of Packet 1 to recover Packet 2 and the flag inside.`,
    },
    {
      id: deterministicUuid('chal:demo-5'),
      title: 'MedBay Blackbox PCAP',
      category: 'Forensics',
      difficulty: 'Medium',
      basePoints: 350,
      minPoints: 100,
      decay: 10,
      flag: flags.forensics1,
      description: `### Sector Briefing: MedBay Scanner

MedBay security captured raw Ethernet/IPv4/UDP traffic in \`medbay_capture.pcap\` right before the communications blackout.

Among routine scanner heartbeats on port \`9000\`, an unknown process exfiltrated two payload fragments over UDP port \`4444\`. Inspect the PCAP (Wireshark, \`tshark\`, Python, or \`strings\`) and reassemble the flag.`,
    },
  ] as const;

  for (const ch of challengeSpecs) {
    const salt = generateSalt();
    const flagHash = hashFlag(ch.flag, salt);
    await db.query(
      `INSERT INTO challenges (id, event_id, title, description, category, difficulty, base_points, min_points, decay, flag_mode, flag_salt, flag_hash, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'static', $10, $11, TRUE)
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         category = EXCLUDED.category,
         difficulty = EXCLUDED.difficulty,
         base_points = EXCLUDED.base_points,
         min_points = EXCLUDED.min_points,
         decay = EXCLUDED.decay,
         flag_salt = EXCLUDED.flag_salt,
         flag_hash = EXCLUDED.flag_hash`,
      [
        ch.id,
        demoEventId,
        ch.title,
        ch.description,
        ch.category,
        ch.difficulty,
        ch.basePoints,
        ch.minPoints,
        ch.decay,
        salt,
        flagHash,
      ],
    );
  }

  // Generate & store real challenge attachments
  const c1Token = Buffer.from(flags.web1, 'utf8').toString('base64');
  const beaconHttpBuf = Buffer.from(
    `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nX-Crew-Sector: comms-bay\r\nX-Airlock-Token: ${c1Token}\r\n\r\n{"beacon":"online","hint":"Decode X-Airlock-Token from Base64"}\n`,
    'utf8',
  );

  const navNotesBuf = Buffer.from(
    `# Nav-Console Auth Memo\n\nCadet tokens are issued by GET /sandbox/nav-console as Base64 JSON:\n\n\`\`\`json\n{\n  "crew": "cadet",\n  "role": "cadet",\n  "clearance": 1\n}\n\`\`\`\n\nNotice the vault checks \`role === "captain"\` and \`clearance >= 9\`, and forgot HMAC verification.\n`,
    'utf8',
  );

  const distressHex = Buffer.from(caesarEncrypt(flags.crypto1, 7), 'utf8').toString('hex');
  const distressBuf = Buffer.from(
    `# Intercepted Distress Signal (Hex of Caesar+7)\nPAYLOAD_HEX=${distressHex}\n`,
    'utf8',
  );

  const p1 = Buffer.from('SKELD_TELEMETRY_V2|STATUS=NOMINAL|CORE_TEMP=318K', 'utf8');
  const p2 = Buffer.from(`OVERRIDE_AUTH|FLAG=${flags.crypto2}|END`, 'utf8');
  const keySeed = crypto.createHash('sha512').update('skeld-reactor-otp-keystream-v1').digest();
  const xorHex = (buf: Buffer) => {
    const out = Buffer.alloc(buf.length);
    for (let i = 0; i < buf.length; i++) {
      out[i] = buf[i]! ^ keySeed[i % keySeed.length]!;
    }
    return out.toString('hex');
  };
  const reactorJsonBuf = Buffer.from(
    JSON.stringify(
      {
        cipher: 'XOR-STREAM-REUSE',
        known_packet1_plaintext: p1.toString('utf8'),
        packet1_hex: xorHex(p1),
        packet2_hex: xorHex(p2),
      },
      null,
      2,
    ),
    'utf8',
  );

  const pcapBuf = buildDemoPcap(flags.forensics1);

  const attachmentSpecs = [
    { id: deterministicUuid('att:1'), challengeId: challengeSpecs[0].id, filename: 'beacon_capture.http', mime: 'text/plain', buf: beaconHttpBuf },
    { id: deterministicUuid('att:2'), challengeId: challengeSpecs[1].id, filename: 'nav_console_notes.md', mime: 'text/markdown', buf: navNotesBuf },
    { id: deterministicUuid('att:3'), challengeId: challengeSpecs[2].id, filename: 'distress_transmission.txt', mime: 'text/plain', buf: distressBuf },
    { id: deterministicUuid('att:4'), challengeId: challengeSpecs[3].id, filename: 'reactor_packets.json', mime: 'application/json', buf: reactorJsonBuf },
    { id: deterministicUuid('att:5'), challengeId: challengeSpecs[4].id, filename: 'medbay_capture.pcap', mime: 'application/vnd.tcpdump.pcap', buf: pcapBuf },
  ];

  for (const att of attachmentSpecs) {
    const saved = await saveSafeAttachmentBuffer(att.buf, att.filename);
    await db.query(
      `INSERT INTO challenge_attachments (id, challenge_id, original_name, stored_name, mime_type, size_bytes, sha256, file_data)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET
         original_name = EXCLUDED.original_name,
         stored_name = EXCLUDED.stored_name,
         size_bytes = EXCLUDED.size_bytes,
         sha256 = EXCLUDED.sha256,
         file_data = EXCLUDED.file_data`,
      [att.id, att.challengeId, saved.originalName, saved.storedName, att.mime, saved.sizeBytes, saved.sha256, att.buf],
    );
  }

  // Demo Teams & Members
  const [adminUser, player1, player2, limeUser, purpleUser, orangeUser, pinkUser] = users;
  const teamRed = { id: deterministicUuid('team:red'), name: 'Red Squadron', inviteCode: 'RED-CREW', suitColor: 'red', captainId: player1.id };
  const teamRats = { id: deterministicUuid('team:rats'), name: 'Reactor Rats', inviteCode: 'RATS-09', suitColor: 'lime', captainId: limeUser.id };
  const teamVoid = { id: deterministicUuid('team:void'), name: 'Void Walkers', inviteCode: 'VOID-42', suitColor: 'purple', captainId: purpleUser.id };
  const teamGhosts = { id: deterministicUuid('team:ghosts'), name: 'MedBay Ghosts', inviteCode: 'GHOST-7', suitColor: 'orange', captainId: orangeUser.id };
  const teams = [teamRed, teamRats, teamVoid, teamGhosts];
  void adminUser;

  for (const t of teams) {
    await db.query(
      `INSERT INTO teams (id, event_id, name, invite_code, suit_color, is_solo, captain_user_id)
       VALUES ($1, $2, $3, $4, $5, FALSE, $6)
       ON CONFLICT (id) DO NOTHING`,
      [t.id, demoEventId, t.name, t.inviteCode, t.suitColor, t.captainId],
    );
  }

  const memberships = [
    { id: deterministicUuid('tm:p1'), teamId: teamRed.id, userId: player1.id },
    { id: deterministicUuid('tm:p2'), teamId: teamRed.id, userId: player2.id },
    { id: deterministicUuid('tm:lime'), teamId: teamRats.id, userId: limeUser.id },
    { id: deterministicUuid('tm:purple'), teamId: teamVoid.id, userId: purpleUser.id },
    { id: deterministicUuid('tm:orange'), teamId: teamGhosts.id, userId: orangeUser.id },
    { id: deterministicUuid('tm:pink'), teamId: teamGhosts.id, userId: pinkUser.id },
  ];

  for (const m of memberships) {
    await db.query(
      `INSERT INTO team_members (id, event_id, team_id, user_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (event_id, user_id) DO NOTHING`,
      [m.id, demoEventId, m.teamId, m.userId],
    );
  }

  // Initial staggered solves so live scoreboard + rank/score history chart look active immediately,
  // while leaving Challenges 2, 3, 4, 5 open for Red Squadron (player1 & player2) to solve!
  const initialSolves = [
    {
      id: deterministicUuid('solve:1'),
      teamId: teamRats.id,
      userId: limeUser.id,
      challengeId: challengeSpecs[0].id, // Web 1 (First Blood!)
      firstBlood: true,
      at: new Date(now - 3.5 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: deterministicUuid('solve:2'),
      teamId: teamVoid.id,
      userId: purpleUser.id,
      challengeId: challengeSpecs[0].id,
      firstBlood: false,
      at: new Date(now - 3.0 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: deterministicUuid('solve:3'),
      teamId: teamRats.id,
      userId: limeUser.id,
      challengeId: challengeSpecs[2].id, // Crypto 1 (First Blood!)
      firstBlood: true,
      at: new Date(now - 2.4 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: deterministicUuid('solve:4'),
      teamId: teamGhosts.id,
      userId: orangeUser.id,
      challengeId: challengeSpecs[0].id,
      firstBlood: false,
      at: new Date(now - 2.0 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: deterministicUuid('solve:5'),
      teamId: teamGhosts.id,
      userId: pinkUser.id,
      challengeId: challengeSpecs[1].id, // Web 2 (First Blood!)
      firstBlood: true,
      at: new Date(now - 1.3 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: deterministicUuid('solve:6'),
      teamId: teamVoid.id,
      userId: purpleUser.id,
      challengeId: challengeSpecs[2].id, // Crypto 1
      firstBlood: false,
      at: new Date(now - 0.9 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: deterministicUuid('solve:7'),
      teamId: teamRats.id,
      userId: limeUser.id,
      challengeId: challengeSpecs[4].id, // Forensics 1 (First Blood!)
      firstBlood: true,
      at: new Date(now - 0.5 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: deterministicUuid('solve:8'),
      teamId: teamRed.id, // Red Squadron (CyanPulse solved Challenge 1 -> shared with RedVisor!)
      userId: player2.id,
      challengeId: challengeSpecs[0].id,
      firstBlood: false,
      at: new Date(now - 0.25 * 60 * 60 * 1000).toISOString(),
    },
  ];

  for (const s of initialSolves) {
    await db.query(
      `INSERT INTO solves (id, event_id, challenge_id, team_id, user_id, is_first_blood, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (challenge_id, team_id) DO NOTHING`,
      [s.id, demoEventId, s.challengeId, s.teamId, s.userId, s.firstBlood, s.at],
    );
    await db.query(
      `INSERT INTO submissions (id, event_id, challenge_id, user_id, team_id, submitted_preview, result, created_at)
       VALUES ($1, $2, $3, $4, $5, '[REDACTED_VALID_FLAG]', 'correct', $6)
       ON CONFLICT (id) DO NOTHING`,
      [deterministicUuid(`sub:${s.id}`), demoEventId, s.challengeId, s.userId, s.teamId, s.at],
    );
  }

  // One incorrect demo submission for audit visibility
  await db.query(
    `INSERT INTO submissions (id, event_id, challenge_id, user_id, team_id, submitted_preview, result, created_at)
     VALUES ($1, $2, $3, $4, $5, 'CTF{wrong_beacon_guess}', 'incorrect', $6)
     ON CONFLICT (id) DO NOTHING`,
    [
      deterministicUuid('sub:demo-incorrect'),
      demoEventId,
      challengeSpecs[2].id,
      player2.id,
      teamRed.id,
      new Date(now - 0.2 * 60 * 60 * 1000).toISOString(),
    ],
  );

  return { seeded: true };
}

const isEntry =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntry) {
  (async () => {
    const force = process.argv.includes('--force');
    const db = await initDatabase();
    const cache = await initCache();
    try {
      await runMigrations(db);
      const result = await seedDatabase(db, { force });
      const demoEventId = deterministicUuid('event:demo-skeld');
      await rebuildEventLeaderboard(db, cache, demoEventId);
      console.info(
        result.seeded
          ? `[Seed] Demo Event, 5 challenges, attachments, and demo accounts seeded (${db.mode} + ${cache.mode})`
          : `[Seed] Demo Event already exists (${db.mode}). Pass --force to re-seed.`,
      );
    } finally {
      await cache.close();
      await db.close();
    }
  })().catch((err) => {
    console.error('[Seed] Failed:', err);
    process.exit(1);
  });
}
