import React from 'react';
import { Bell, Check, Trash2 } from 'lucide-react';
import type { NotificationItem } from '../game/types';

interface NotificationsViewProps {
  items: NotificationItem[];
  isSignedIn: boolean;
  onRequestSignIn: () => void;
  onMarkRead: (id: string) => void;
  onDelete: (id: string) => void;
  onOpenInviteRoom: (roomCode: string) => void;
  onOpenSocial: () => void;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  items,
  isSignedIn,
  onRequestSignIn,
  onMarkRead,
  onDelete,
  onOpenInviteRoom,
  onOpenSocial,
}) => {
  if (!isSignedIn) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-10 text-center border border-[#DDD5C6]">
          <Bell className="w-10 h-10 text-[#132A2E] mx-auto mb-3" />
          <h1 className="font-display text-3xl font-semibold">Notifications</h1>
          <p className="text-sm text-[#566166] mt-2">
            Sign in to receive friend requests, game invitations, and match alerts.
          </p>
          <button
            type="button"
            onClick={onRequestSignIn}
            className="mt-5 px-6 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold cursor-pointer"
          >
            Sign In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-5">
      <div className="pb-4 border-b border-[#FAF8F3]/15">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#FAF8F3]">
          Notifications
        </h1>
        <p className="text-sm text-[#D8CFC0] mt-1">
          Friend requests, private invitations, match updates, and tournament alerts.
        </p>
      </div>

      <div className="bg-[#FAF8F3] text-[#1C2326] rounded-xl border border-[#DDD5C6] overflow-hidden">
        {items.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#566166]">
            You are all caught up.
          </div>
        ) : (
          <div className="divide-y divide-[#ECE6D8]">
            {items.map((n) => (
              <div
                key={n.id}
                className={`flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm ${
                  n.read ? 'opacity-70' : 'bg-[#F7F3EB]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-[#1C2326]">{n.title}</div>
                  <p className="text-xs text-[#566166] mt-0.5">{n.body}</p>
                </div>
                <div className="flex items-center gap-2">
                  {(n.category === 'game_invite' || n.category === 'invite_accepted' || n.category === 'rematch') &&
                    n.actionCode && (
                      <button
                        type="button"
                        onClick={() => {
                          onMarkRead(n.id);
                          onOpenInviteRoom(n.actionCode!);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-xs font-semibold cursor-pointer"
                      >
                        Open Room
                      </button>
                    )}
                  {(n.category === 'friend_request' || n.category === 'friend_accepted') && (
                    <button
                      type="button"
                      onClick={() => {
                        onMarkRead(n.id);
                        onOpenSocial();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-xs font-semibold cursor-pointer"
                    >
                      View
                    </button>
                  )}
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => onMarkRead(n.id)}
                      title="Mark read"
                      className="p-1.5 rounded-lg border border-[#C9BFA9] text-[#047857] cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDelete(n.id)}
                    title="Delete"
                    className="p-1.5 rounded-lg border border-[#C9BFA9] text-[#566166] hover:text-[#DC2626] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
