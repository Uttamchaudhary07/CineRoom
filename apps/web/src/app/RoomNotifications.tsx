import { useCallback, useEffect, useRef, useState } from "react";

export type RoomNoticeKind = "success" | "info" | "error";

export interface RoomNotice {
  id: number;
  message: string;
  kind: RoomNoticeKind;
}

export function useRoomNotifications() {
  const [notices, setNotices] = useState<RoomNotice[]>([]);
  const nextId = useRef(0);

  const notify = useCallback((message: string, kind: RoomNoticeKind = "info") => {
    const notice = { id: nextId.current++, message, kind };
    setNotices((current) => {
      if (current.some((item) => item.message === message && item.kind === kind)) return current;
      return [...current.slice(-2), notice];
    });
  }, []);

  const dismiss = useCallback((id: number) => {
    setNotices((current) => current.filter((notice) => notice.id !== id));
  }, []);

  return { notices, notify, dismiss };
}

const noticeColors: Record<RoomNoticeKind, string> = {
  success: "bg-emerald-400",
  info: "bg-zinc-400",
  error: "bg-rose-400",
};

function Notice({ notice, onDismiss }: { notice: RoomNotice; onDismiss: (id: number) => void }) {
  useEffect(() => {
    const timeout = window.setTimeout(() => onDismiss(notice.id), notice.kind === "error" ? 10000 : 5500);
    return () => window.clearTimeout(timeout);
  }, [notice.id, notice.kind, onDismiss]);

  return (
    <div className="pointer-events-auto flex items-start gap-3 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-zinc-100 shadow-xl">
      <span aria-hidden="true" className={"mt-1.5 size-2 shrink-0 rounded-full " + noticeColors[notice.kind]} />
      <p role={notice.kind === "error" ? "alert" : "status"} className="min-w-0 flex-1 break-words text-sm leading-5">
        {notice.message}
      </p>
      <button
        type="button"
        aria-label="Dismiss notification"
        className="-m-1 flex size-7 shrink-0 items-center justify-center rounded-md text-lg leading-none text-zinc-300 hover:bg-zinc-700 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-200"
        onClick={() => onDismiss(notice.id)}
      >
        ×
      </button>
    </div>
  );
}

export function RoomNotifications({ notices, onDismiss }: {
  notices: RoomNotice[];
  onDismiss: (id: number) => void;
}) {
  if (notices.length === 0) return null;
  return (
    <aside
      aria-label="Room notifications"
      className="pointer-events-none fixed top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] z-50 grid w-[min(23rem,calc(100vw-2rem))] gap-2"
    >
      {notices.map((notice) => <Notice key={notice.id} notice={notice} onDismiss={onDismiss} />)}
    </aside>
  );
}
