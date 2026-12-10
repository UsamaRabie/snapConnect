import SavedPost from "../models/savedPost.model";
import { ApiError } from "../utils/apiError";
import { paginateQuery } from "../utils/helpers";
import { getActivePost } from "./post.service";

const POPULATE = { path: "post", populate: { path: "user", select: "username fullName avatar" } };

export const savePost = async (userId: string, postId: string) => {
  await getActivePost(postId);

  const existing = await SavedPost.findOne({ user: userId, post: postId });
  if (existing) return { saved: true };

  await SavedPost.create({ user: userId, post: postId });
  return { saved: true };
};

export const unsavePost = async (userId: string, postId: string) => {
  const existing = await SavedPost.findOne({ user: userId, post: postId });
  if (!existing) throw new ApiError(404, "Post not saved");
  await existing.deleteOne();
  return { saved: false };
};

export const getSavedPosts = async (userId: string, page = 1, limit = 10) => {
  const { page: safePage, limit: safeLimit, skip } = paginateQuery(page, limit);

  // A saved post that was archived or deleted must not appear, and must not be
  // counted either, or the page would come back shorter than its own total.
  const saved = await SavedPost.find({ user: userId })
    .sort({ createdAt: -1 })
    .populate(POPULATE)
    .lean();

  const visible = saved.filter((s) => {
    const p = s.post as any;
    return p && !p.isArchived;
  });

  const total = visible.length;
  const posts = visible
    .slice(skip, skip + safeLimit)
    .map((s) => {
      const p = s.post as any;
      if (!p) return null;
      return {
        _id: p._id.toString(),
        user: p.user
          ? { id: p.user._id.toString(), username: p.user.username, fullName: p.user.fullName, avatar: p.user.avatar }
          : null,
        caption: p.caption,
        image: p.image,
        location: p.location,
        tags: p.tags || [],
        likesCount: p.likesCount ?? 0,
        commentsCount: p.commentsCount ?? 0,
        isLiked: false,
        isSaved: true,
        isArchived: p.isArchived ?? false,
        createdAt: p.createdAt?.toISOString?.() || p.createdAt,
        updatedAt: p.updatedAt?.toISOString?.() || p.updatedAt,
      };
    })
    .filter(Boolean);

  return {
    posts,
    pagination: { page: safePage, limit: safeLimit, total, totalPages: Math.ceil(total / safeLimit) },
  };
};

export const getSavedPostIds = async (userId: string, postIds: string[]): Promise<Set<string>> => {
  const saved = await SavedPost.find({ user: userId, post: { $in: postIds } })
    .select("post")
    .lean();
  return new Set(saved.map((s) => s.post.toString()));
};
