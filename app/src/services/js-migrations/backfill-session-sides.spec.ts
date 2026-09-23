import migrations from '@/drizzle/migrations';
import { readSession } from '@/db/sessions';
import { RecordedWeightedExercise, Session } from '@/models/session-models';
import {
  makeRecordedExercise,
  makeSession,
  makeWeightedBlueprint,
  tickAt,
} from '@/models/session-models/__test__/helpers';
import { Weight } from '@/models/weight';
import { migrateDatabase, type MigrationBundle } from '@/services/database-migration-service';
import { jsMigrations } from '@/services/js-migrations';
import { sql } from 'drizzle-orm';
import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { openDatabaseAsync } from 'expo-sqlite';
import { describe, expect, it } from 'vitest';

const upTo = (tag: string): MigrationBundle => ({
  ...migrations,
  journal: { ...migrations.journal, entries: migrations.journal.entries.filter((x) => x.tag <= tag) },
});
const pinnedUpTo = (tag: string) => jsMigrations.filter((x) => x.after <= tag);

async function createLegacyDb(sessions: Session[]): Promise<ExpoSQLiteDatabase> {
  const db = drizzle(await openDatabaseAsync(':memory:'));
  await migrateDatabase(db, upTo('0008_far_catseye'), []);
  for (const session of sessions) {
    db.run(
      sql`INSERT INTO session (id, active, payload) VALUES (${session.id}, 0, ${JSON.stringify(session.toJSON())})`,
    );
  }
  return db;
}

function splitWorkout() {
  const curl = makeWeightedBlueprint({ name: 'Cable curl', sets: 2, unilateral: true, trackPower: true });
  const squat = makeWeightedBlueprint();
  return makeSession([curl, squat]).with({
    recordedExercises: [
      makeRecordedExercise(curl, [12, 11, 12, undefined], new Weight(15, 'kilograms'), (index) => tickAt(9, index))
        .withWeight(1, new Weight(12.5, 'kilograms'), 'thisSide')
        .withPower(0, 180),
      makeRecordedExercise(squat, [5], new Weight(100, 'kilograms'), () => tickAt(9, 30)),
    ],
  });
}

const json = (session: Session | undefined) => session && Session.fromJSON(session.toJSON()).toJSON();

describe('BACKFILL_SESSION_SIDES', () => {
  it('brings back the sides of a split exercise logged before relational storage', async () => {
    const session = splitWorkout();
    const db = await createLegacyDb([session]);

    await migrateDatabase(db, migrations, jsMigrations);

    expect(json(readSession(db, session.id))).toEqual(json(session));
  });

  it('leaves alone a set that changed after the sessions were exploded', async () => {
    const session = splitWorkout();
    const db = await createLegacyDb([session]);
    await migrateDatabase(db, upTo('0018_session_deload'), pinnedUpTo('0018_session_deload'));
    db.run(
      sql`UPDATE weighted_set SET completedAtMs = completedAtMs + 1 WHERE sessionId = ${session.id} AND exerciseOrd = 0 AND ord = 1`,
    );

    await migrateDatabase(db, migrations, jsMigrations);

    const curl = readSession(db, session.id)!.recordedExercises[0] as RecordedWeightedExercise;
    expect(curl.blueprint.unilateral).toBe(true);
    expect(curl.potentialSets.map((set) => set.side)).toEqual(['left', undefined, 'left', 'right']);
  });
});
