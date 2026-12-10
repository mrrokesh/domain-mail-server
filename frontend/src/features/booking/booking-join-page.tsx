import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { ApiProblem, writeLive } from '../../lib/api';
import { useDocumentTitle } from '../../lib/use-document-title';
import { LiveRoom } from '../meet/live-room';

export const joinSchema = z.object({
  title: z.string(),
  start: z.string(),
  livekitUrl: z.string(),
  token: z.string(),
  adapter: z.string(),
});

export type JoinResult = z.infer<typeof joinSchema>;

export const ROOM_TIMES_NOTE =
  'The room opens 15 minutes before the start time and closes 30 minutes after the meeting ends.';

/** Turns a join reply into a room to show, or a reason it cannot open. */
export function roomOrProblem(result: JoinResult): { room: JoinResult } | { problem: string } {
  if (result.adapter !== 'livekit' || !result.livekitUrl.startsWith('ws')) {
    return { problem: 'Video calls are not set up on this server yet.' };
  }
  return { room: result };
}

export function joinProblem(error: unknown): string {
  if (error instanceof ApiProblem) {
    if (error.code === 'API-VAL-001') return ROOM_TIMES_NOTE;
    if (error.code === 'API-RES-404') return 'This join link is not valid.';
    return error.action;
  }
  return 'Could not open the meeting.';
}

/** Public page a guest opens from the link in their booking confirmation. */
export function BookingJoinPage() {
  const { slug = '', bookingId = '' } = useParams();
  const [search] = useSearchParams();
  const key = search.get('key') ?? '';
  useDocumentTitle('Join meeting');
  const [room, setRoom] = useState<JoinResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function join() {
    setPending(true);
    setProblem(null);
    try {
      const result = await writeLive(
        `/public/booking/${slug}/join`,
        { method: 'POST', body: JSON.stringify({ bookingId, key }) },
        (input) => {
          const parsed = joinSchema.safeParse(input);
          return parsed.success ? parsed.data : null;
        },
      );
      const outcome = roomOrProblem(result.data);
      if ('room' in outcome) setRoom(outcome.room);
      else setProblem(outcome.problem);
    } catch (error) {
      setProblem(joinProblem(error));
    } finally {
      setPending(false);
    }
  }

  if (room) {
    return <LiveRoom url={room.livekitUrl} token={room.token} onLeave={() => setRoom(null)} />;
  }

  return (
    <div className="read stack">
      <h1 className="h1">Join your meeting</h1>
      <p className="muted">{ROOM_TIMES_NOTE}</p>
      {key ? null : <p>This link is missing its key. Use the full link from your confirmation.</p>}
      <div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={pending || !key}
          onClick={() => void join()}
        >
          {pending ? 'Opening…' : 'Join meeting'}
        </button>
      </div>
      {problem ? <p role="alert">{problem}</p> : null}
    </div>
  );
}
