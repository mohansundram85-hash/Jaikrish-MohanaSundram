import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  Flag,
  Mail,
  RefreshCw,
  Search,
  Send,
  Swords,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  BlockRecord,
  FriendshipRecord,
  GameInviteRecord,
  PlayerProfileData,
  PresenceRecord,
} from '../game/types';
import { closeGameRoom, createGameRoom } from '../services/roomService';
import {
  acceptFriendRequest,
  blockPlayer,
  buildInviteShareUrl,
  fetchBlocks,
  fetchFriendships,
  fetchInvites,
  fetchPresenceMap,
  removeFriendship,
  reportPlayer,
  respondToInvite,
  searchPlayerByUsername,
  sendFriendRequest,
  sendGameInvite,
  unblockPlayer,
} from '../services/socialService';
import { toSafePlayerError } from '../utils/safeError';

interface SocialViewProps {
  profile: PlayerProfileData;
  isSignedIn: boolean;
  initialTab?: 'friends' | 'invites' | 'blocked';
  onRequestSignIn: () => void;
  onOpenRoomCode: (roomCode: string) => void;
}

export const SocialView: React.FC<SocialViewProps> = ({
  profile,
  isSignedIn,
  initialTab = 'friends',
  onRequestSignIn,
  onOpenRoomCode,
}) => {
  const [tab, setTab] = useState<'friends' | 'invites' | 'blocked'>(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [friends, setFriends] = useState<FriendshipRecord[]>([]);
  const [invites, setInvites] = useState<GameInviteRecord[]>([]);
  const [blocks, setBlocks] = useState<BlockRecord[]>([]);
  const [presence, setPresence] = useState<Record<string, PresenceRecord>>({});
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [searchResult, setSearchResult] = useState<{ uid: string; username: string } | null>(null);
  const [searchNotFound, setSearchNotFound] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ uid: string; username: string } | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canUse = isSignedIn && !profile.isLocalGuest;

  const loadAll = useCallback(async () => {
    if (!canUse) return;
    setLoading(true);
    setError(null);
    try {
      const [fr, inv, blk] = await Promise.all([
        fetchFriendships(profile.ownerId),
        fetchInvites(profile.ownerId),
        fetchBlocks(profile.ownerId),
      ]);
      setFriends(fr);
      setInvites(inv);
      setBlocks(blk);
      const otherIds = fr.map((f) => (f.userA === profile.ownerId ? f.userB : f.userA));
      setPresence(await fetchPresenceMap(otherIds));
    } catch (err) {
      setError(toSafePlayerError(err, 'Unable to load social data right now.', 'social'));
    } finally {
      setLoading(false);
    }
  }, [canUse, profile.ownerId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSearchNotFound(false);
    setSearchResult(null);
    try {
      const found = await searchPlayerByUsername(searchText);
      if (!found) {
        setSearchNotFound(true);
      } else {
        setSearchResult(found);
      }
    } catch (err) {
      setError(toSafePlayerError(err, 'Search failed. Please try again.', 'social'));
    }
  };

  const handleSendFriendRequest = async (uid: string, username: string) => {
    setError(null);
    setNotice(null);
    try {
      await sendFriendRequest(profile.username, uid, username);
      setNotice(`Friend request sent to ${username}.`);
      setSearchResult(null);
      setSearchText('');
      await loadAll();
    } catch (err) {
      setError(
        toSafePlayerError(
          err,
          'Could not send friend request right now. Please try again.',
          'friend_request'
        )
      );
    }
  };

  const handleInviteFriend = async (friendUid: string, friendUsername: string) => {
    setError(null);
    setNotice(null);
    let createdRoom: Awaited<ReturnType<typeof createGameRoom>> | null = null;
    try {
      const room = await createGameRoom(profile.username, false);
      createdRoom = room;
      await sendGameInvite({
        inviterUsername: profile.username,
        inviteeId: friendUid,
        inviteeUsername: friendUsername,
        roomCode: room.roomCode,
      });
      const shareUrl = buildInviteShareUrl(room.roomCode);
      void navigator.clipboard?.writeText(shareUrl).catch(() => undefined);
      const isOnline = Boolean(presence[friendUid]?.online);
      setNotice(
        isOnline
          ? `Private room ${room.roomCode} created and invite sent to ${friendUsername}. Link copied.`
          : `Private room ${room.roomCode} created and invite sent to ${friendUsername}. ${friendUsername} appears offline — they can still join when they return using the invite link.`
      );
      await loadAll();
      setTab('invites');
    } catch (err) {
      if (createdRoom) {
        await closeGameRoom(createdRoom).catch(() => undefined);
      }
      setError(toSafePlayerError(err, 'Could not send game invitation right now.', 'social'));
    }
  };

  const handleAcceptInvite = async (invite: GameInviteRecord) => {
    setError(null);
    if (invite.status === 'expired' || (invite.expiresAtMs > 0 && Date.now() > invite.expiresAtMs)) {
      await respondToInvite(invite, 'expired', profile.username).catch(() => undefined);
      setError('That invitation has expired.');
      await loadAll();
      return;
    }
    try {
      await respondToInvite(invite, 'accepted', profile.username);
      onOpenRoomCode(invite.roomCode);
    } catch (err) {
      setError(toSafePlayerError(err, 'Could not accept invitation right now.', 'social'));
    }
  };

  const handleReportSubmit = async () => {
    if (!reportTarget) return;
    setError(null);
    try {
      await reportPlayer(reportTarget.uid, reportTarget.username, reportReason);
      setNotice(`Report submitted for ${reportTarget.username}.`);
      setReportTarget(null);
      setReportReason('');
    } catch (err) {
      setError(toSafePlayerError(err, 'Could not submit report right now.', 'social'));
    }
  };

  if (!canUse) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-10 text-center border border-[#DDD5C6] shadow-xl">
          <Users className="w-10 h-10 text-[#132A2E] mx-auto mb-3" />
          <h1 className="font-display text-3xl font-semibold">Friends &amp; Invitations</h1>
          <p className="text-sm text-[#566166] mt-2 max-w-md mx-auto leading-relaxed">
            Sign in with Google and claim a permanent username to add friends, send private
            match invitations, and challenge players directly on the 100-box board.
          </p>
          <button
            type="button"
            onClick={onRequestSignIn}
            className="mt-6 px-6 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] cursor-pointer"
          >
            Sign In &amp; Claim Username
          </button>
        </div>
      </div>
    );
  }

  const acceptedFriends = friends.filter((f) => f.status === 'accepted');
  const incomingRequests = friends.filter(
    (f) => f.status === 'pending' && f.requesterId !== profile.ownerId
  );
  const outgoingRequests = friends.filter(
    (f) => f.status === 'pending' && f.requesterId === profile.ownerId
  );

  const pendingIncomingInvites = invites.filter(
    (i) => i.inviteeId === profile.ownerId && i.status === 'pending'
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#FAF8F3]/15">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#FAF8F3]">
            Friends &amp; Invitations
          </h1>
          <p className="text-sm text-[#D8CFC0] mt-1">
            Connect by permanent username and launch private 10×10 matches instantly.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FAF8F3]/10 border border-[#FAF8F3]/20 text-xs font-semibold text-[#FAF8F3] hover:bg-[#FAF8F3]/20 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'friends', label: `Friends (${acceptedFriends.length})` },
            {
              id: 'invites',
              label: `Invitations (${pendingIncomingInvites.length})`,
            },
            { id: 'blocked', label: `Blocked (${blocks.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === item.id
                ? 'bg-[#FAF8F3] text-[#132A2E]'
                : 'bg-[#0D1E21]/70 text-[#D8CFC0] border border-[#FAF8F3]/15 hover:text-[#FAF8F3]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="text-xs text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-lg px-4 py-2.5">
          {error}
        </div>
      )}
      {notice && (
        <div className="text-xs text-[#A7F3D0] bg-[#064E3B]/45 border border-[#10B981]/40 rounded-lg px-4 py-2.5">
          {notice}
        </div>
      )}

      {tab === 'friends' && (
        <div className="space-y-6">
          {/* Exact username search */}
          <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-5 border border-[#DDD5C6]">
            <h2 className="font-display text-xl font-semibold mb-3">Find a Player</h2>
            <form onSubmit={(e) => void handleSearch(e)} className="flex gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Exact username (e.g. PlayerAlpha)"
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-white border border-[#C9BFA9] text-sm text-[#1C2326] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] cursor-pointer"
              >
                Search
              </button>
            </form>
            {searchNotFound && (
              <p className="text-xs text-[#78716C] mt-2">No player found with that username.</p>
            )}
            {searchResult && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-[#F2ECE1] px-4 py-3 border border-[#E5DEC9]">
                <span className="font-semibold text-sm">{searchResult.username}</span>
                {searchResult.uid === profile.ownerId ? (
                  <span className="text-xs text-[#566166]">That’s you</span>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      void handleSendFriendRequest(searchResult.uid, searchResult.username)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-xs font-semibold hover:bg-[#1C3C42] cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Add Friend
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Pending requests */}
          {(incomingRequests.length > 0 || outgoingRequests.length > 0) && (
            <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-5 border border-[#DDD5C6] space-y-3">
              <h2 className="font-display text-xl font-semibold">Pending Requests</h2>
              {incomingRequests.map((req) => {
                const otherName = req.userA === profile.ownerId ? req.usernameB : req.usernameA;
                return (
                  <div
                    key={req.pairId}
                    className="flex flex-wrap items-center justify-between gap-3 py-2 border-b border-[#ECE6D8] last:border-b-0 text-sm"
                  >
                    <span>
                      <strong>{otherName}</strong> sent you a friend request
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void acceptFriendRequest(req, profile.username)
                            .then(() => loadAll())
                            .catch((err) =>
                              setError(
                                toSafePlayerError(
                                  err,
                                  'Could not accept friend request right now.',
                                  'friend_request'
                                )
                              )
                            )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void removeFriendship(req.pairId)
                            .then(() => loadAll())
                            .catch((err) =>
                              setError(
                                toSafePlayerError(
                                  err,
                                  'Could not decline friend request right now.',
                                  'social'
                                )
                              )
                            )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#C9BFA9] text-xs font-semibold text-[#566166] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Decline
                      </button>
                    </div>
                  </div>
                );
              })}
              {outgoingRequests.map((req) => {
                const otherName = req.userA === profile.ownerId ? req.usernameB : req.usernameA;
                return (
                  <div
                    key={req.pairId}
                    className="flex flex-wrap items-center justify-between gap-3 py-2 border-b border-[#ECE6D8] last:border-b-0 text-sm"
                  >
                    <span className="text-[#566166]">
                      Waiting for <strong className="text-[#1C2326]">{otherName}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void removeFriendship(req.pairId)
                          .then(() => loadAll())
                          .catch((err) =>
                            setError(
                              toSafePlayerError(
                                err,
                                'Could not cancel friend request right now.',
                                'social'
                              )
                            )
                          )
                      }
                      className="text-xs font-semibold text-[#B45309] hover:underline cursor-pointer"
                    >
                      Cancel Request
                    </button>
                  </div>
                );
              })}
            </section>
          )}

          {/* Accepted friends */}
          <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl border border-[#DDD5C6] overflow-hidden">
            <div className="px-5 py-3.5 bg-[#F2ECE1] border-b border-[#E5DEC9] flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold">Your Friends</h2>
              <span className="font-mono text-xs text-[#566166] tabular-nums">
                {acceptedFriends.length}
              </span>
            </div>
            {acceptedFriends.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#566166]">
                No friends added yet. Search a player’s username above to connect and play.
              </div>
            ) : (
              <div className="divide-y divide-[#ECE6D8]">
                {acceptedFriends.map((f) => {
                  const otherUid = f.userA === profile.ownerId ? f.userB : f.userA;
                  const otherName = f.userA === profile.ownerId ? f.usernameB : f.usernameA;
                  const p = presence[otherUid];
                  return (
                    <div
                      key={f.pairId}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            p?.online ? 'bg-[#059669]' : 'bg-[#A8A29E]'
                          }`}
                          aria-hidden="true"
                        />
                        <div>
                          <div className="font-semibold text-[#1C2326]">{otherName}</div>
                          <div className="text-[11px] text-[#566166]">
                            {p?.online
                              ? 'Online now'
                              : p?.lastSeenMs
                                ? `Last active ${new Date(p.lastSeenMs).toLocaleDateString()}`
                                : 'Offline'}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleInviteFriend(otherUid, otherName)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-xs font-semibold hover:bg-[#1C3C42] cursor-pointer"
                        >
                          <Swords className="w-3.5 h-3.5" />
                          Invite to Play
                        </button>
                        <button
                          type="button"
                          onClick={() => setReportTarget({ uid: otherUid, username: otherName })}
                          title="Report player"
                          className="p-1.5 rounded-lg border border-[#C9BFA9] text-[#566166] hover:text-[#B45309] cursor-pointer"
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void blockPlayer(otherUid, otherName)
                              .then(() => loadAll())
                              .catch((err) =>
                                setError(
                                  toSafePlayerError(
                                    err,
                                    'Could not block player right now.',
                                    'social'
                                  )
                                )
                              )
                          }
                          title="Block player"
                          className="p-1.5 rounded-lg border border-[#C9BFA9] text-[#566166] hover:text-[#DC2626] cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void removeFriendship(f.pairId)
                              .then(() => loadAll())
                              .catch((err) =>
                                setError(
                                  toSafePlayerError(
                                    err,
                                    'Could not remove friend right now.',
                                    'social'
                                  )
                                )
                              )
                          }
                          title="Remove friend"
                          className="p-1.5 rounded-lg border border-[#C9BFA9] text-[#566166] hover:text-[#DC2626] cursor-pointer"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'invites' && (
        <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl border border-[#DDD5C6] overflow-hidden">
          <div className="px-5 py-3.5 bg-[#F2ECE1] border-b border-[#E5DEC9] flex items-center gap-2">
            <Mail className="w-4 h-4 text-[#132A2E]" />
            <h2 className="font-display text-xl font-semibold">Game Invitations</h2>
          </div>
          {invites.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#566166]">
              No invitations yet. Invite any friend from your Friends tab to start a private match.
            </div>
          ) : (
            <div className="divide-y divide-[#ECE6D8]">
              {invites.map((inv) => {
                const isIncoming = inv.inviteeId === profile.ownerId;
                return (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm"
                  >
                    <div>
                      <div className="font-semibold text-[#1C2326]">
                        {isIncoming
                          ? `${inv.inviterUsername} invited you`
                          : `Invited ${inv.inviteeUsername}`}
                      </div>
                      <div className="text-xs text-[#566166] font-mono">
                        Room {inv.roomCode} · Status: {inv.status}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {inv.status === 'pending' && isIncoming && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleAcceptInvite(inv)}
                            className="px-3.5 py-1.5 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer"
                          >
                            Accept &amp; Join
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void respondToInvite(inv, 'rejected', profile.username)
                                .then(() => loadAll())
                                .catch((err) =>
                                  setError(
                                    toSafePlayerError(
                                      err,
                                      'Could not decline invitation right now.',
                                      'social'
                                    )
                                  )
                                )
                            }
                            className="px-3 py-1.5 rounded-lg border border-[#C9BFA9] text-xs font-semibold text-[#566166] cursor-pointer"
                          >
                            Decline
                          </button>
                        </>
                      )}
                      {inv.status === 'pending' && !isIncoming && (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenRoomCode(inv.roomCode)}
                            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-xs font-semibold cursor-pointer"
                          >
                            <Send className="w-3 h-3" />
                            Open Room
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard
                                ?.writeText(buildInviteShareUrl(inv.roomCode))
                                .catch(() => undefined);
                              setNotice(`Invite link for ${inv.roomCode} copied.`);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#C9BFA9] text-xs font-semibold cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            Copy Link
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void respondToInvite(inv, 'cancelled', profile.username)
                                .then(() => loadAll())
                                .catch((err) =>
                                  setError(
                                    toSafePlayerError(
                                      err,
                                      'Could not cancel invitation right now.',
                                      'social'
                                    )
                                  )
                                )
                            }
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#B45309] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </>
                      )}
                      {inv.status === 'accepted' && (
                        <button
                          type="button"
                          onClick={() => onOpenRoomCode(inv.roomCode)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-xs font-semibold cursor-pointer"
                        >
                          <Send className="w-3 h-3" />
                          Open Room
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab === 'blocked' && (
        <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl border border-[#DDD5C6] overflow-hidden">
          <div className="px-5 py-3.5 bg-[#F2ECE1] border-b border-[#E5DEC9]">
            <h2 className="font-display text-xl font-semibold">Blocked Players</h2>
          </div>
          {blocks.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#566166]">
              No blocked players.
            </div>
          ) : (
            <div className="divide-y divide-[#ECE6D8]">
              {blocks.map((b) => (
                <div
                  key={b.blockId}
                  className="flex items-center justify-between gap-3 px-5 py-3.5 text-sm"
                >
                  <span className="font-semibold">{b.blockedUsername}</span>
                  <button
                    type="button"
                    onClick={() =>
                      void unblockPlayer(b.blockId)
                        .then(() => loadAll())
                        .catch((err) =>
                          setError(
                            toSafePlayerError(
                              err,
                              'Could not unblock player right now.',
                              'social'
                            )
                          )
                        )
                    }
                    className="px-3 py-1.5 rounded-lg border border-[#C9BFA9] text-xs font-semibold cursor-pointer"
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Simple Report Dialog */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-[#FAF8F3] text-[#1C2326] rounded-xl border border-[#DDD5C6] max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-display text-xl font-semibold">
              Report {reportTarget.username}
            </h3>
            <textarea
              rows={3}
              maxLength={240}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Briefly describe the issue (max 240 characters)..."
              className="w-full rounded-lg border border-[#C9BFA9] bg-white p-3 text-sm text-[#1C2326] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setReportTarget(null);
                  setReportReason('');
                }}
                className="px-4 py-2 rounded-lg border border-[#C9BFA9] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleReportSubmit()}
                className="px-4 py-2 rounded-lg bg-[#B45309] text-white text-xs font-semibold cursor-pointer"
              >
                Submit Report
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
