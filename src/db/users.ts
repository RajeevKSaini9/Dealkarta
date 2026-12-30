import { db } from './index.ts';
import { users } from './schema.ts';

export async function getOrCreateFirebaseUser(
  uid: string,
  email: string,
  fullName?: string | null
) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email: email.trim().toLowerCase(),
        fullName: fullName ? fullName.trim() : null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: email.trim().toLowerCase(),
          ...(fullName ? { fullName: fullName.trim() } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
