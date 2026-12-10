import mongoose, { Document, Schema } from "mongoose";
import { conversationKey } from "../utils/conversationKey";

export interface IConversation extends Document {
  _id: mongoose.Types.ObjectId;
  participants: mongoose.Types.ObjectId[];
  /** Canonical pair key ("smaller-id:larger-id"). Unique per pair of users. */
  key: string;
  lastMessage?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const conversationSchema = new Schema<IConversation>(
  {
    participants: [
      {
        type: Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
    ],
    key: {
      type: String,
      required: true,
      // Unique so a pair of users can only ever own one conversation, which is what
      // stops two simultaneous "message" clicks from creating two chats.
      // Sparse so the index can be built on a database that still holds conversations
      // from before this field existed; scripts/merge-duplicate-conversations.ts
      // backfills those and removes the duplicates.
      unique: true,
      sparse: true,
    },
    lastMessage: {
      type: Schema.Types.ObjectId,
      ref: "Message",
    },
  },
  { timestamps: true }
);

// Fill the key from participants on every write path, so no caller can create a
// conversation that the unique index does not cover.
conversationSchema.pre("validate", function () {
  if (!this.key && Array.isArray(this.participants) && this.participants.length === 2) {
    const [a, b] = this.participants.map((p: unknown) =>
      String((p as { _id?: unknown })?._id ?? p)
    );
    this.key = conversationKey(a, b);
  }
});

conversationSchema.index({ participants: 1 });
conversationSchema.index({ updatedAt: -1 });

export default mongoose.model<IConversation>("Conversation", conversationSchema);
