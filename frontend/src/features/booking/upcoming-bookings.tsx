import { useQuery } from '@tanstack/react-query';
import { Video } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { Icon } from '../../components/ui/icon';
import { Badge } from '../../components/ui/primitives';
import { readOrFallback, writeLive } from '../../lib/api';
import { LiveRoom } from '../meet/live-room';
import {
  ROOM_TIMES_NOTE,
  joinProblem,
  joinSchema,
  roomOrProblem,
  type JoinResult,
} from './booking-join-page';

const bookingSchema = z.object({
  id: z.string(),
  pageTitle: z.string(),
  start: z.string(),
  durationMinutes: z.number(),
  name: z.string(),
  email: z.string(),
});

function parseBookings(input: unknown) {
  const parsed = z.object({ bookings: z.array(bookingSchema) }).safeParse(input);
  return parsed.success ? parsed.data.bookings : null;
}

/** Slot times are UTC wall-clock strings; show them in the viewer's own time. */
function localTime(start: string): string {
  return new Date(`${start}Z`).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** The host's upcoming bookings, each with a Join button for its own room. */
export function UpcomingBookings() {
  const bookings = useQuery({
    queryKey: ['booking', 'appointments'],
    queryFn: () => readOrFallback('/booking/appointments', parseBookings, []),
  });
  const [room, setRoom] = useState<JoinResult | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);

  async function join(id: string) {
    setProblem(null);
    try {
      const result = await writeLive(
        `/booking/appointments/${id}/join`,
        { method: 'POST' },
        (input) => {
          const parsed = joinSchema.safeParse(input);
          return parsed.success ? parsed.data : null;
        },
      );
      const outcome = roomOrProblem(result.data);
      if ('room' in outcome) setRoom(outcome.room);
      else setProblem({ id, text: outcome.problem });
    } catch (error) {
      setProblem({ id, text: joinProblem(error) });
    }
  }

  if (room) {
    return <LiveRoom url={room.livekitUrl} token={room.token} onLeave={() => setRoom(null)} />;
  }

  const list = bookings.data ?? [];
  if (list.length === 0) return null;

  return (
    <section className="card stack-3" aria-label="Upcoming bookings">
      <h2 className="h3">Upcoming bookings</h2>
      <p className="caption muted">{ROOM_TIMES_NOTE}</p>
      <ul className="stack-3">
        {list.map((item) => (
          <li key={item.id} className="spread">
            <div className="stack-1">
              <p className="strong">
                {item.name} <span className="muted">· {item.email}</span>
              </p>
              <p className="caption muted">
                {item.pageTitle} · {localTime(item.start)}
              </p>
              {problem?.id === item.id ? (
                <p className="caption" role="alert">
                  {problem.text}
                </p>
              ) : null}
            </div>
            <div className="cluster-2">
              <Badge>{item.durationMinutes} min</Badge>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => void join(item.id)}
              >
                <Icon icon={Video} size={16} />
                <span>Join</span>
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
