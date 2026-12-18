import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import type { Server as SocketIOServer } from 'socket.io';

describe('CTF-Builder Core Security, Scoring, Team Solves & Real-time Suite', () => {
  let tmpUploadDir = '';
  let db: Awaited<ReturnType<typeof import('../db/client.js').initDatabase>>;
  let cache: Awaited<ReturnType<typeof import('../cache/redis.js').initCache>>;
  let httpServer: http.Server;
  let ioServer: SocketIOServer;
  let baseUrl = '';
  let app: ReturnType<typeof import('../app.js').createApp>;

  let adminToken = '';
  let player1Token = '';
  let player2Token = '';
  let outsiderToken = '';
  let demoEventId = '';
  let upcomingEventId = '';
  let demoChallenges: Array<{ id: string; title: string; category: string; attachments: Array<{ id: string; filename: string }> }> = [];

  beforeAll(async () => {
    tmpUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ctf-builder-test-'));
    process.env.UPLOAD_DIR = tmpUploadDir;
    process.env.NODE_ENV = 'test';
    process.env.USE_EMBEDDED_PG = 'true';
    process.env.USE_MEMORY_REDIS = 'true';
    process.env.RATE_LIMIT_CHALLENGE_MAX = '5';
    process.env.RATE_LIMIT_CHALLENGE_WINDOW_SEC = '60';

    const [{ initDatabase }, { runMigrations }, { seedDatabase }, { initCache }, { createApp }, { createSocketServer }] =
      await Promise.all([
        import('../db/client.js'),
        import('../db/migrate.js'),
        import('../db/seed.js'),
        import('../cache/redis.js'),
        import('../app.js'),
        import('../sockets/index.js'),
      ]);

    db = await initDatabase({ useEmbeddedPg: 'true', embeddedPgDir: ':memory:' });
    cache = await initCache({ useMemoryRedis: 'true' });
    await runMigrations(db);
    await seedDatabase(db, { force: true });

    let ioRef: SocketIOServer | null = null;
    app = createApp({ db, cache, getIo: () => ioRef });
    httpServer = http.createServer(app);
    ioServer = createSocketServer(httpServer, db);
    ioRef = ioServer;

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    // Authenticate seeded Admin, Player 1, Player 2, and register a new participant
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'commander@ctfbuilder.dev',
      password: 'Commander!2026',
      requiredRole: 'admin',
    });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.token;

    const p1Login = await request(app).post('/api/auth/login').send({
      email: 'player1@ctfbuilder.dev',
      password: 'Crewmate!2026',
    });
    expect(p1Login.status).toBe(200);
    player1Token = p1Login.body.token;

    const p2Login = await request(app).post('/api/auth/login').send({
      email: 'player2@ctfbuilder.dev',
      password: 'Crewmate!2026',
    });
    expect(p2Login.status).toBe(200);
    player2Token = p2Login.body.token;

    const regRes = await request(app).post('/api/auth/register').send({
      username: 'TestRookie',
      email: 'rookie@example.com',
      password: 'Password123!',
      role: 'admin', // Must be ignored and forced to 'participant'!
      suitColor: 'teal',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.user.role).toBe('participant');
    outsiderToken = regRes.body.token;

    const eventsRes = await request(app).get('/api/events');
    expect(eventsRes.status).toBe(200);
    const events = eventsRes.body.events as Array<{ id: string; slug: string; status: string }>;
    demoEventId = events.find((e) => e.slug === 'demo-event')!.id;
    upcomingEventId = events.find((e) => e.slug === 'polus-reactor-siege')!.id;
  });

  afterAll(async () => {
    ioServer?.close();
    httpServer?.close();
    await cache?.close();
    await db?.close();
    if (tmpUploadDir) {
      await fs.rm(tmpUploadDir, { recursive: true, force: true });
    }
  });

  it('blocks participants from admin API routes and admin login', async () => {
    const adminAttempt = await request(app).post('/api/auth/login').send({
      email: 'player1@ctfbuilder.dev',
      password: 'Crewmate!2026',
      requiredRole: 'admin',
    });
    expect(adminAttempt.status).toBe(403);

    const eventsGet = await request(app)
      .get('/api/admin/events')
      .set('Authorization', `Bearer ${player1Token}`);
    expect(eventsGet.status).toBe(403);

    const chalGet = await request(app)
      .get(`/api/admin/events/${demoEventId}/challenges`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(chalGet.status).toBe(403);
  });

  it('enforces event timing gates before start_time and after end_time', async () => {
    const upcomingChalRes = await request(app)
      .get(`/api/events/${upcomingEventId}/challenges`)
      .set('Authorization', `Bearer ${player1Token}`);
    expect(upcomingChalRes.status).toBe(403);
    expect(upcomingChalRes.body.code).toBe('EVENT_NOT_STARTED');

    // Create an ended published event as admin and confirm submissions are rejected
    const pastStart = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    const pastEnd = new Date(Date.now() - 1 * 3600 * 1000).toISOString();
    const endedEventRes = await request(app)
      .post('/api/admin/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Past Drill',
        startTime: pastStart,
        endTime: pastEnd,
        isPublished: true,
        scoringMode: 'fixed',
      });
    expect(endedEventRes.status).toBe(201);
    const endedId = endedEventRes.body.event.id as string;

    const endedChal = await request(app)
      .post(`/api/admin/events/${endedId}/challenges`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Closed Vault',
        description: 'Ended challenge',
        category: 'Misc',
        difficulty: 'Easy',
        basePoints: 100,
        minPoints: 100,
        flagMode: 'static',
        flag: 'CTF{ended_flag}',
      });
    expect(endedChal.status).toBe(201);

    const submitAfterEnd = await request(app)
      .post(`/api/events/${endedId}/challenges/${endedChal.body.challenge.id}/submit`)
      .set('Authorization', `Bearer ${player1Token}`)
      .send({ flag: 'CTF{ended_flag}' });
    expect(submitAfterEnd.status).toBe(403);
    expect(submitAfterEnd.body.code).toBe('EVENT_ENDED');
  });

  it('never leaks flags or flag hashes on participant APIs', async () => {
    const res = await request(app)
      .get(`/api/events/${demoEventId}/challenges`)
      .set('Authorization', `Bearer ${player1Token}`);
    expect(res.status).toBe(200);
    demoChallenges = res.body.challenges;
    expect(demoChallenges.length).toBe(5);

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('flag_hash');
    expect(serialized).not.toContain('flagHash');
    expect(serialized).not.toContain('flag_salt');
    expect(serialized).not.toContain('flagSalt');
    expect(serialized).not.toContain('dynamic_prefix');
    expect(serialized).not.toContain('dynamicPrefix');
    expect(serialized).not.toContain('CTF{airlock_c0mms_r3c0very}');
    expect(serialized).not.toContain('CTF{c4pt41n_cl34r4nc3_gr4nt3d}');
    expect(serialized).not.toContain('CTF{v1s0r_ch4nn3l_s3cur3d}');
    expect(serialized).not.toContain('CTF{n3v3r_r3us3_0tp_k3ys}');
    expect(serialized).not.toContain('CTF{m3db4y_p4ck3t_hunt3r}');
  });

  it('rejects unsafe upload extensions and serves safe attachments with nosniff', async () => {
    const chalId = demoChallenges[0]!.id;
    const badUpload = await request(app)
      .post(`/api/admin/challenges/${chalId}/attachments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('<script>alert(1)</script>'), 'xss.html');
    expect(badUpload.status).toBe(400);

    const goodUpload = await request(app)
      .post(`/api/admin/challenges/${chalId}/attachments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('diagnostic=ok\n'), '../../weird-name.txt');
    expect(goodUpload.status).toBe(201);
    const attId = goodUpload.body.attachment.id as string;

    // Simulate ephemeral cloud disk wipe: download must still succeed from PostgreSQL BYTEA
    await fs.rm(tmpUploadDir, { recursive: true, force: true });

    const dl = await request(app)
      .get(`/api/events/${demoEventId}/attachments/${attId}/download`)
      .set('Authorization', `Bearer ${player1Token}`);
    expect(dl.status).toBe(200);
    expect((dl.body as Buffer).toString('utf8')).toBe('diagnostic=ok\n');
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
    expect(dl.headers['content-disposition']).toContain('attachment;');

    await request(app)
      .delete(`/api/admin/attachments/${attId}`)
      .set('Authorization', `Bearer ${adminToken}`);
  });

  it('shares solves across teammates, enforces single-award, rate limits brute-force, and emits UPDATE_SCOREBOARD', async () => {
    const airlock = demoChallenges.find((c) => c.title === 'Airlock Beacon')!;
    const navConsole = demoChallenges.find((c) => c.title === 'Nav-Console Cookie Forgery')!;
    const distress = demoChallenges.find((c) => c.title === 'Distress Cipher Alpha')!;
    const reactor = demoChallenges.find((c) => c.title === 'Reactor Key Reuse')!;
    const medbay = demoChallenges.find((c) => c.title === 'MedBay Blackbox PCAP')!;

    // Player 1 already sees teammate CyanPulse's solve on Airlock Beacon
    const p1ChallengeList = await request(app)
      .get(`/api/events/${demoEventId}/challenges`)
      .set('Authorization', `Bearer ${player1Token}`);
    const p1Airlock = (p1ChallengeList.body.challenges as Array<{ id: string; solvedByTeam: boolean; solveInfo: { solvedByUsername: string } }>).find(
      (c) => c.id === airlock.id,
    )!;
    expect(p1Airlock.solvedByTeam).toBe(true);
    expect(p1Airlock.solveInfo.solvedByUsername).toBe('CyanPulse');

    // Connect Socket.io listener and confirm room join before Player 1 solves Nav-Console
    const socket = ioClient(baseUrl, {
      auth: { token: player2Token },
      transports: ['websocket'],
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Socket failed to join event room')), 4000);
      socket.on('connect', () => {
        socket.emit('join_event', demoEventId);
      });
      socket.on('joined_event', () => {
        clearTimeout(timer);
        resolve();
      });
    });

    const updatePromise = new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for UPDATE_SCOREBOARD')), 4000);
      socket.on('UPDATE_SCOREBOARD', (payload: Record<string, unknown>) => {
        if (payload.latestSolve) {
          clearTimeout(timer);
          resolve(payload);
        }
      });
    });

    // Solve Challenge 2 via sandbox Nav-Console forgery
    const forgedBadge = Buffer.from(
      JSON.stringify({ crew: 'cadet', role: 'captain', clearance: 9 }),
      'utf8',
    ).toString('base64');
    const vaultRes = await request(app).get(`/sandbox/nav-console/vault?badge=${forgedBadge}`);
    expect(vaultRes.status).toBe(200);
    const navFlag = vaultRes.body.flag as string;

    const solveNav = await request(app)
      .post(`/api/events/${demoEventId}/challenges/${navConsole.id}/submit`)
      .set('Authorization', `Bearer ${player1Token}`)
      .send({ flag: navFlag });
    expect(solveNav.status).toBe(200);
    expect(solveNav.body.status).toBe('correct');

    const socketPayload = await updatePromise;
    expect((socketPayload.latestSolve as { challengeId: string }).challengeId).toBe(navConsole.id);
    socket.disconnect();

    // Teammate Player 2 tries submitting the same flag -> must return already_solved without double points
    const dupSolve = await request(app)
      .post(`/api/events/${demoEventId}/challenges/${navConsole.id}/submit`)
      .set('Authorization', `Bearer ${player2Token}`)
      .send({ flag: navFlag });
    expect(dupSolve.status).toBe(200);
    expect(dupSolve.body.status).toBe('already_solved');

    // Verify Challenges 3, 4, and 5 attachments are genuinely solvable!
    // Challenge 3: Distress Cipher Alpha
    const c3Dl = await request(app)
      .get(`/api/events/${demoEventId}/attachments/${distress.attachments[0]!.id}/download`)
      .set('Authorization', `Bearer ${player1Token}`);
    const hexMatch = c3Dl.body.toString('utf8').match(/PAYLOAD_HEX=([0-9a-f]+)/i)!;
    const shifted = Buffer.from(hexMatch[1]!, 'hex').toString('utf8');
    const c3Flag = [...shifted]
      .map((ch) => {
        const code = ch.charCodeAt(0);
        if (code >= 65 && code <= 90) return String.fromCharCode(((code - 65 - 7 + 26) % 26) + 65);
        if (code >= 97 && code <= 122) return String.fromCharCode(((code - 97 - 7 + 26) % 26) + 97);
        return ch;
      })
      .join('');
    const solveC3 = await request(app)
      .post(`/api/events/${demoEventId}/challenges/${distress.id}/submit`)
      .set('Authorization', `Bearer ${player1Token}`)
      .send({ flag: c3Flag });
    expect(solveC3.body.status).toBe('correct');

    // Challenge 4: Reactor Key Reuse
    const c4Dl = await request(app)
      .get(`/api/events/${demoEventId}/attachments/${reactor.attachments[0]!.id}/download`)
      .set('Authorization', `Bearer ${player1Token}`);
    const reactorJson = JSON.parse(c4Dl.body.toString('utf8')) as {
      known_packet1_plaintext: string;
      packet1_hex: string;
      packet2_hex: string;
    };
    const p1Buf = Buffer.from(reactorJson.known_packet1_plaintext, 'utf8');
    const c1Buf = Buffer.from(reactorJson.packet1_hex, 'hex');
    const c2Buf = Buffer.from(reactorJson.packet2_hex, 'hex');
    const p2Buf = Buffer.alloc(c2Buf.length);
    for (let i = 0; i < c2Buf.length; i++) {
      p2Buf[i] = c2Buf[i]! ^ c1Buf[i]! ^ p1Buf[i]!;
    }
    const c4Flag = p2Buf.toString('utf8').match(/CTF\{[^}]+\}/)![0];
    const solveC4 = await request(app)
      .post(`/api/events/${demoEventId}/challenges/${reactor.id}/submit`)
      .set('Authorization', `Bearer ${player1Token}`)
      .send({ flag: c4Flag });
    expect(solveC4.body.status).toBe('correct');

    // Challenge 5: MedBay Blackbox PCAP (plus rate-limit check beforehand using TestRookie!)
    const soloRes = await request(app)
      .post(`/api/events/${demoEventId}/teams/solo`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(soloRes.status).toBe(201);

    for (let i = 0; i < 5; i++) {
      const wrong = await request(app)
        .post(`/api/events/${demoEventId}/challenges/${medbay.id}/submit`)
        .set('Authorization', `Bearer ${outsiderToken}`)
        .send({ flag: `CTF{wrong_${i}}` });
      expect(wrong.status).toBe(200);
      expect(wrong.body.status).toBe('incorrect');
    }

    const throttled = await request(app)
      .post(`/api/events/${demoEventId}/challenges/${medbay.id}/submit`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({ flag: 'CTF{wrong_6}' });
    expect(throttled.status).toBe(429);
    expect(throttled.body.status).toBe('rate_limited');
    expect(Number(throttled.headers['retry-after'])).toBeGreaterThan(0);

    // Solve MedBay PCAP for Player 1 by parsing real libpcap packet records
    const c5Dl = await request(app)
      .get(`/api/events/${demoEventId}/attachments/${medbay.attachments[0]!.id}/download`)
      .set('Authorization', `Bearer ${player1Token}`);
    const pcapBuf = c5Dl.body as Buffer;
    // Verify valid libpcap little-endian magic bytes 0xd4 0xc3 0xb2 0xa1
    expect(pcapBuf.readUInt32LE(0)).toBe(0xa1b2c3d4);
    const payloads: string[] = [];
    let offset = 24;
    while (offset + 16 <= pcapBuf.length) {
      const inclLen = pcapBuf.readUInt32LE(offset + 8);
      const pktStart = offset + 16;
      const udpPayload = pcapBuf.subarray(pktStart + 42, pktStart + inclLen).toString('utf8');
      payloads.push(udpPayload);
      offset = pktStart + inclLen;
    }
    const p1Line = payloads.find((p) => p.includes('seq=1'))!;
    const p2Line = payloads.find((p) => p.includes('seq=2'))!;
    const part1 = p1Line.match(/data=([^\s]+)/)![1]!;
    const part2 = p2Line.match(/data=([^\s]+)/)![1]!;
    const solveC5 = await request(app)
      .post(`/api/events/${demoEventId}/challenges/${medbay.id}/submit`)
      .set('Authorization', `Bearer ${player1Token}`)
      .send({ flag: `${part1}${part2}` });
    expect(solveC5.body.status).toBe('correct');

    // Verify scoreboard reads cleanly from Redis cache
    const sbRes = await request(app).get(`/api/events/${demoEventId}/scoreboard`);
    expect(sbRes.status).toBe(200);
    expect(sbRes.body.scoreboard.cacheSource).toBe('redis-hit');
    const redTeam = (sbRes.body.scoreboard.standings as Array<{ teamName: string; solveCount: number }>).find(
      (s) => s.teamName === 'Red Squadron',
    )!;
    expect(redTeam.solveCount).toBe(5);
  });

  it('supports dynamic per-team flag derivation & verification without exposing flags', async () => {
    const createDyn = await request(app)
      .post(`/api/admin/events/${demoEventId}/challenges`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Dynamic Comms Key',
        description: 'Per-team dynamic flag test',
        category: 'Pwn',
        difficulty: 'Hard',
        basePoints: 400,
        minPoints: 100,
        flagMode: 'dynamic',
        dynamicPrefix: 'CTF{dyn_',
      });
    expect(createDyn.status).toBe(201);
    const dynChalId = createDyn.body.challenge.id as string;

    // Fetch Player 1's team id
    const myTeamRes = await request(app)
      .get(`/api/events/${demoEventId}/teams/me`)
      .set('Authorization', `Bearer ${player1Token}`);
    const redTeamId = myTeamRes.body.team.id as string;

    // Preview dynamic flag using admin-only route
    const previewRes = await request(app)
      .post(`/api/admin/challenges/${dynChalId}/preview-dynamic-flag`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ teamId: redTeamId });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.flag).toMatch(/^CTF\{dyn_[0-9a-f]{16}\}$/);

    // Ensure participant cannot call preview-dynamic-flag
    const forbiddenPreview = await request(app)
      .post(`/api/admin/challenges/${dynChalId}/preview-dynamic-flag`)
      .set('Authorization', `Bearer ${player1Token}`)
      .send({ teamId: redTeamId });
    expect(forbiddenPreview.status).toBe(403);

    // Submit the derived dynamic flag as Player 1 -> accepted!
    const submitDyn = await request(app)
      .post(`/api/events/${demoEventId}/challenges/${dynChalId}/submit`)
      .set('Authorization', `Bearer ${player1Token}`)
      .send({ flag: previewRes.body.flag });
    expect(submitDyn.status).toBe(200);
    expect(submitDyn.body.status).toBe('correct');
  });
});
