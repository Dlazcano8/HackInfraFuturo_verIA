import type { CuratedXPost } from '@veria/shared';

/** Simula la página de publicaciones de una cuenta con resúmenes de la muestra. */
export function getMockXTimeline(posts: CuratedXPost[], personId: string, sinceId?: string) {
  const data = posts
    .filter(
      (post) => post.personId === personId && (!sinceId || BigInt(post.postId) > BigInt(sinceId)),
    )
    .sort((a, b) => (BigInt(a.postId) > BigInt(b.postId) ? -1 : a.postId === b.postId ? 0 : 1))
    .map((post) => ({
      id: post.postId,
      text: post.summary,
      created_at: `${post.publishedAt}T00:00:00Z`,
    }));
  return { data, meta: { result_count: data.length } };
}
