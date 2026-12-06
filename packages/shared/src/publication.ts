import { z } from 'zod';

export const curatedXPostSchema = z.object({
  postId: z.string().regex(/^\d{1,20}$/),
  personId: z.string().uuid(),
  authorName: z.string().min(1),
  handle: z.string().regex(/^[A-Za-z0-9_]{1,15}$/),
  publishedAt: z.string().date(),
  title: z.string().min(1),
  summary: z.string().min(1),
  excerpt: z.string().trim().min(1).optional(),
  verificationUrl: z.string().url(),
});

export type CuratedXPost = z.infer<typeof curatedXPostSchema>;

export function xPostUrl(post: Pick<CuratedXPost, 'handle' | 'postId'>): string {
  return `https://x.com/${post.handle}/status/${post.postId}`;
}
