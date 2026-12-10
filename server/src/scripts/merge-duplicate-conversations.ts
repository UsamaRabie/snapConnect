/**
 * One-time repair for direct conversations that were created twice for the same
 * pair of users before `Conversation.key` existed.
 *
 * What it does, per duplicate group:
 *   1. keeps the oldest conversation,
 *   2. moves every message from the others onto it (nothing is deleted),
 *   3. points lastMessage at the newest message and keeps the newest activity time,
 *   4. deletes the now-empty duplicate documents.
 * It then backfills `key` on every remaining conversation and makes sure the unique
 * index exists. Running it twice is a no-op.
 *
 * Usage (from server/):
 *   npm run migrate:conversations -- --dry-run   # report only, change nothing
 *   npm run migrate:conversations                # apply
 * Needs MONGODB_URI, from server/.env or the environment.
 */
import path from "path";
import dotenv from "dotenv";
import mongoose from "mongoose";
import Conversation from "../models/conversation.model";
import Message from "../models/message.model";
import { conversationKey } from "../utils/conversationKey";

interface LeanConversation {
  _id: mongoose.Types.ObjectId;
  participants?: unknown[];
  key?: string;
  lastMessage?: mongoose.Types.ObjectId | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const dryRun = process.argv.includes("--dry-run");

const idsOf = (conversation: LeanConversation): string[] =>
  (conversation.participants ?? []).map((p) =>
    String((p as { _id?: unknown })?._id ?? p)
  );

const main = async (): Promise<void> => {
  dotenv.config({ path: path.resolve(__dirname, "../../.env") });

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is not set (checked the environment and server/.env).");
    process.exit(1);
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  console.log(`Connected to ${mongoose.connection.host}${dryRun ? " (dry run, nothing will be written)" : ""}`);

  const all = (await Conversation.find({})
    .sort({ createdAt: 1, _id: 1 })
    .lean()) as unknown as LeanConversation[];

  console.log(`Conversations found: ${all.length}`);

  const groups = new Map<string, LeanConversation[]>();
  let skipped = 0;

  for (const conversation of all) {
    const ids = idsOf(conversation);
    if (ids.length !== 2 || !ids.every((id) => mongoose.isValidObjectId(id))) {
      skipped += 1;
      console.warn(`Skipping ${conversation._id}: expected exactly 2 valid participants, got ${ids.length}`);
      continue;
    }
    const key = conversationKey(ids[0], ids[1]);
    const group = groups.get(key);
    if (group) group.push(conversation);
    else groups.set(key, [conversation]);
  }

  let duplicateGroups = 0;
  let deleted = 0;
  let emptiedDuplicates = 0;
  let movedMessages = 0;
  let backfilled = 0;
  let groupsWithNoMessages = 0;

  for (const [key, documents] of groups) {
    const [canonical, ...extras] = documents;

    if (extras.length === 0) {
      if (canonical.key !== key) {
        backfilled += 1;
        if (!dryRun) {
          await Conversation.updateOne({ _id: canonical._id }, { $set: { key } }, { timestamps: false });
        }
      }
      continue;
    }

    duplicateGroups += 1;
    const extraIds = extras.map((d) => d._id);
    const messagesInExtras = await Message.countDocuments({ conversation: { $in: extraIds } });
    const messagesInCanonical = await Message.countDocuments({ conversation: canonical._id });
    movedMessages += messagesInExtras;
    if (messagesInExtras === 0) emptiedDuplicates += extraIds.length;
    if (messagesInExtras + messagesInCanonical === 0) groupsWithNoMessages += 1;
    console.log(
      `Merge ${key}: ${documents.length} conversations -> keep ${canonical._id}, ` +
        `remove ${extraIds.length}, move ${messagesInExtras} messages`
    );

    if (dryRun) continue;

    if (messagesInExtras > 0) {
      await Message.updateMany(
        { conversation: { $in: extraIds } },
        { $set: { conversation: canonical._id } }
      );
    }

    const newestMessage = (await Message.findOne({ conversation: canonical._id })
      .sort({ createdAt: -1, _id: -1 })
      .select("_id createdAt")
      .lean()) as { _id: mongoose.Types.ObjectId; createdAt?: Date } | null;

    const activityTimes = [
      ...documents.map((d) => d.updatedAt),
      newestMessage?.createdAt,
    ].filter((d): d is Date => d instanceof Date);

    const newestActivity = activityTimes.length
      ? new Date(Math.max(...activityTimes.map((d) => d.getTime())))
      : undefined;

    const updates: Record<string, unknown> = { key };
    if (newestMessage) updates.lastMessage = newestMessage._id;
    if (newestActivity) updates.updatedAt = newestActivity;

    await Conversation.updateOne({ _id: canonical._id }, { $set: updates }, { timestamps: false });
    await Conversation.deleteMany({ _id: { $in: extraIds } });
    deleted += extraIds.length;
  }

  if (!dryRun) {
    // autoIndex may be off in production, so create the unique index explicitly.
    await Conversation.createIndexes();
  }

  const remaining = (await Conversation.find({}).lean()) as unknown as LeanConversation[];
  const keysSeen = new Map<string, number>();
  for (const conversation of remaining) {
    const ids = idsOf(conversation);
    if (ids.length !== 2) continue;
    const key = conversationKey(ids[0], ids[1]);
    keysSeen.set(key, (keysSeen.get(key) ?? 0) + 1);
  }
  const stillDuplicated = [...keysSeen.entries()].filter(([, count]) => count > 1);
  const missingKey = remaining.filter((c) => !c.key).length;

  const index = dryRun
    ? undefined
    : (await Conversation.collection.indexes()).find((i) => i.unique && (i.key as Record<string, unknown>).key === 1);

  console.log("");
  console.log(`Duplicate groups found:   ${duplicateGroups}`);
  console.log(`Conversations removed:    ${dryRun ? "0 (dry run)" : deleted}`);
  console.log(`  of those with no messages: ${dryRun ? `${emptiedDuplicates} would go` : emptiedDuplicates}`);
  console.log(`Messages moved:           ${dryRun ? `${movedMessages} would move` : movedMessages}`);
  console.log(`Pairs left with no messages at all: ${groupsWithNoMessages}`);
  console.log(`Keys backfilled:          ${dryRun ? `${backfilled} would be set` : backfilled}`);
  console.log(`Conversations skipped:    ${skipped}`);
  console.log(`Conversations remaining:  ${remaining.length}`);
  console.log(`Still duplicated:         ${stillDuplicated.length}`);
  console.log(`Without a key:            ${dryRun ? "n/a (dry run)" : missingKey}`);
  console.log(`Unique index on key:      ${dryRun ? "not checked (dry run)" : index ? "present" : "MISSING"}`);

  if (!dryRun && (stillDuplicated.length > 0 || missingKey > 0 || !index)) {
    console.error("Repair did not finish cleanly; see the counts above.");
    await mongoose.disconnect();
    process.exit(1);
  }

  await mongoose.disconnect();
  console.log(dryRun ? "Dry run complete, nothing was changed." : "Done.");
};

main().catch(async (error) => {
  console.error("Migration failed:", error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
