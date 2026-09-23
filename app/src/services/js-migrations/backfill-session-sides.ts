import { AnyVersionSessionJSON } from '@/models/storage/versions/any';
import { fromOffsetDateTimeJSON } from '@/models/storage/versions/latest';
import { sessionMigrations } from '@/models/storage/versions/migrations';
import type { JsMigration } from '@/services/js-migrations';
import { and, eq, isNull } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

const sessionLegacy = sqliteTable('session_legacy', {
  id: text().primaryKey(),
  payload: text({ mode: 'json' }).$type<AnyVersionSessionJSON>().notNull(),
});

const recordedExercise = sqliteTable('recorded_exercise', {
  sessionId: text().notNull(),
  ord: integer().notNull(),
  name: text().notNull(),
  unilateral: integer({ mode: 'boolean' }),
});

const weightedSet = sqliteTable('weighted_set', {
  sessionId: text().notNull(),
  exerciseOrd: integer().notNull(),
  ord: integer().notNull(),
  completedAtMs: integer(),
  side: text(),
});

/**
 * EXPLODE_SESSIONS ran before these columns existed, so split exercises logged before relational storage
 * lost their sides on the way in. Their payloads are still in `session_legacy`. A row is only filled while it
 * still holds the same exercise or the same set, so a session edited since keeps what it now says.
 */
export const backfillSessionSides: JsMigration = {
  id: 'BACKFILL_SESSION_SIDES',
  after: '0020_session_sides',
  run: (tx) => {
    for (const row of tx.select().from(sessionLegacy).all()) {
      sessionMigrations.migrate(row.payload).recordedExercises.forEach((exercise, exerciseOrd) => {
        if (exercise.type !== 'RecordedWeightedExercise' || !exercise.blueprint.unilateral) {
          return;
        }
        tx.update(recordedExercise)
          .set({ unilateral: true })
          .where(
            and(
              eq(recordedExercise.sessionId, row.id),
              eq(recordedExercise.ord, exerciseOrd),
              eq(recordedExercise.name, exercise.blueprint.name),
            ),
          )
          .run();
        exercise.potentialSets.forEach((set, ord) => {
          if (!set.side) {
            return;
          }
          tx.update(weightedSet)
            .set({ side: set.side })
            .where(
              and(
                eq(weightedSet.sessionId, row.id),
                eq(weightedSet.exerciseOrd, exerciseOrd),
                eq(weightedSet.ord, ord),
                set.set
                  ? eq(
                      weightedSet.completedAtMs,
                      fromOffsetDateTimeJSON(set.set.completionDateTime).toInstant().toEpochMilli(),
                    )
                  : isNull(weightedSet.completedAtMs),
              ),
            )
            .run();
        });
      });
    }
  },
};
