import { PgBoss } from 'pg-boss';
import { query } from '../db';
import { processTripAuthoritative } from './drivePipelineService';

const QUEUE_PROCESS_TRIP = 'drive-trip-process';
const QUEUE_REPROCESS_BATCH = 'drive-reprocess-batch';
const QUEUE_RETENTION_CLEANUP = 'drive-retention-cleanup';

class DriveQueueService {
  private boss: PgBoss | null = null;
  private started = false;

  public async start(): Promise<void> {
    if (this.started) return;
    const rawDatabaseUrl =
      process.env.DATABASE_URL ||
      'postgresql://carering_user:carering_secure_password@localhost:5433/carering';
    const connectionString = rawDatabaseUrl.trim();
    const isRemoteDb = !connectionString.includes('localhost') && !connectionString.includes('127.0.0.1');
    const useSsl =
      process.env.DB_SSL === 'true' || isRemoteDb || connectionString.includes('sslmode=require');

    try {
      this.boss = new PgBoss({
        connectionString,
        ssl: useSsl ? { rejectUnauthorized: false } : undefined,
        schema: 'pgboss',
      });

      this.boss.on('error', (err) => {
        console.error('[DriveQueue] pg-boss error:', err);
      });

      await this.boss.start();
      await this.boss.createQueue(QUEUE_PROCESS_TRIP);
      await this.boss.createQueue(QUEUE_REPROCESS_BATCH);
      await this.boss.createQueue(QUEUE_RETENTION_CLEANUP);

      await this.boss.work<{ tripId: string }>(QUEUE_PROCESS_TRIP, async (jobs) => {
        for (const job of jobs) {
          const startedAt = Date.now();
          try {
            await processTripAuthoritative(job.data.tripId);
            console.log(
              JSON.stringify({
                metric: 'drive_queue_job_done',
                queue: QUEUE_PROCESS_TRIP,
                tripId: job.data.tripId,
                latencyMs: Date.now() - startedAt,
              })
            );
          } catch (err: any) {
            console.error(
              JSON.stringify({
                metric: 'drive_queue_job_failed',
                queue: QUEUE_PROCESS_TRIP,
                tripId: job.data.tripId,
                error: err?.message || String(err),
              })
            );
            throw err;
          }
        }
      });

      await this.boss.work<{ tripIds: string[] }>(QUEUE_REPROCESS_BATCH, async (jobs) => {
        for (const job of jobs) {
          const deltas: Array<{ tripId: string; before: number | null; after: number | null }> = [];
          for (const tripId of job.data.tripIds) {
            const res = await processTripAuthoritative(tripId, { isReprocess: true });
            deltas.push({ tripId, before: res.previousScore, after: res.newScore });
          }
          console.log(JSON.stringify({ metric: 'drive_reprocess_batch_done', count: deltas.length, deltas }));
        }
      });

      await this.boss.work(QUEUE_RETENTION_CLEANUP, async () => {
        const evRes = await query<{ count: string }>(
          `WITH updated AS (
             UPDATE drive_events SET evidence = NULL
             WHERE evidence IS NOT NULL AND evidence_expires_at < NOW()
             RETURNING id
           ) SELECT COUNT(*)::text AS count FROM updated`
        );
        const trRes = await query<{ count: string }>(
          `WITH deleted AS (
             DELETE FROM trip_tracks
             WHERE expires_at < NOW()
             RETURNING trip_id
           ) SELECT COUNT(*)::text AS count FROM deleted`
        );
        console.log(
          JSON.stringify({
            metric: 'drive_retention_cleanup',
            nulledEvidenceCount: Number(evRes[0]?.count || 0),
            deletedTracksCount: Number(trRes[0]?.count || 0),
          })
        );
      });

      await this.boss.schedule(QUEUE_RETENTION_CLEANUP, '0 3 * * *');
      this.started = true;
      console.log('✅ [DriveQueue] pg-boss worker started for drive telematics.');
    } catch (err: any) {
      console.warn('[DriveQueue] Could not start pg-boss (will run inline fallback):', err?.message || err);
      this.boss = null;
    }
  }

  public async enqueueTripProcessing(tripId: string): Promise<string | null> {
    if (this.boss && this.started) {
      return await this.boss.send(QUEUE_PROCESS_TRIP, { tripId });
    }
    // Inline fallback when pg-boss is unavailable
    await processTripAuthoritative(tripId);
    return null;
  }

  public async enqueueReprocess(tripIds: string[]): Promise<string | null> {
    if (this.boss && this.started) {
      return await this.boss.send(QUEUE_REPROCESS_BATCH, { tripIds });
    }
    for (const id of tripIds) {
      await processTripAuthoritative(id, { isReprocess: true });
    }
    return null;
  }

  public async stop(): Promise<void> {
    if (this.boss && this.started) {
      await this.boss.stop();
      this.started = false;
    }
  }
}

export const driveQueueService = new DriveQueueService();
