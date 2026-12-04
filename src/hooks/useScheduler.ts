import { useCallback } from 'react';
import type { ScheduledPost } from '../types/editor';
import { deleteScheduledPost, saveScheduledPost } from '../utils/db';
import { deleteCloudScheduledPost, upsertCloudScheduledPost } from '../lib/supabase';
import { useProjectStore } from '../stores/projectStore';
import { useUiStore } from '../stores/uiStore';
import { useAuthStore } from '../stores/authStore';

/**
 * Calendario / programacion de publicaciones, extraido de App.tsx.
 */
export function useScheduler() {
  const setScheduledPosts = useProjectStore((s) => s.setScheduledPosts);
  const setSchedulerTarget = useUiStore((s) => s.setSchedulerTarget);
  const setActiveView = useUiStore((s) => s.setActiveView);
  const notify = useUiStore((s) => s.notify);
  const authSession = useAuthStore((s) => s.authSession);

  const handleScheduleClip = useCallback((projectId: string, clipId: string) => {
    setSchedulerTarget({ projectId, clipId });
    setActiveView('scheduler');
  }, []);

  const handleCreatePost = useCallback(
    async (post: ScheduledPost) => {
      await saveScheduledPost(post).catch(() => {});
      if (authSession?.user?.id) {
        void upsertCloudScheduledPost(authSession.user.id, post);
      }
      setScheduledPosts((prev) =>
        [...prev, post].sort(
          (a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime(),
        ),
      );
    },
    [authSession?.user?.id],
  );

  const handleUpdatePostStatus = useCallback(
    async (id: string, status: ScheduledPost['status']) => {
      setScheduledPosts((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          const updated = { ...p, status };
          saveScheduledPost(updated).catch(() => {});
          if (authSession?.user?.id) {
            void upsertCloudScheduledPost(authSession.user.id, updated);
          }
          return updated;
        }),
      );
    },
    [authSession?.user?.id],
  );

  const handleDeletePost = useCallback(
    async (id: string) => {
      await deleteScheduledPost(id).catch(() => {});
      if (authSession?.user?.id) {
        void deleteCloudScheduledPost(authSession.user.id, id);
      }
      setScheduledPosts((prev) => prev.filter((p) => p.id !== id));
      notify('Publicación eliminada');
    },
    [authSession?.user?.id, notify],
  );

  return { handleScheduleClip, handleCreatePost, handleUpdatePostStatus, handleDeletePost };
}
