import {
  congressAttendanceSchema,
  curatedXPostSchema,
  type CongressAttendance,
  type CuratedXPost,
} from '@veria/shared';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ProfileVotes } from '../components/LegislativeVotes';
import { ChatConversation } from '../components/ChatConversation';
import { usePoliticosMode } from '../politicos/Diagram';
import { formatDay, loadRoster, type Politician } from '../politicos/model';
import { PatrimonySection } from '../politicos/PatrimonySection';
import { NewsSection } from '../politicos/NewsSection';
import { PollsSection } from '../politicos/PollsSection';
import { XPostCard } from '../politicos/XPostCard';
import '../politicos.css';

const apiBase = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');

function formatRate(rate: number) {
  return `${(rate * 100).toFixed(1).replace('.', ',')}%`;
}

const MONTH_LABEL: Record<string, string> = {
  '01': 'ene',
  '02': 'feb',
  '03': 'mar',
  '04': 'abr',
  '05': 'may',
  '06': 'jun',
  '07': 'jul',
  '08': 'ago',
  '09': 'sept',
  '10': 'oct',
  '11': 'nov',
  '12': 'dic',
};

function monthLabel(value: string) {
  const [year, month] = value.split('-');
  return `${MONTH_LABEL[month ?? ''] ?? month} ${year}`;
}

export function PoliticoPage() {
  usePoliticosMode(true);
  const { id } = useParams();
  const [person, setPerson] = useState<Politician | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadRoster()
      .then((roster) => {
        if (!cancelled) setPerson(id ? (roster.byId.get(id) ?? null) : null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <section className="politicos-page profile-page">
      <Link className="profile-back" to="/politicos">
        ← Políticos
      </Link>
      {error ? <p className="politicos-status">{error}</p> : null}
      {person === undefined && !error ? <p className="politicos-status">Cargando…</p> : null}
      {person === null ? (
        <p className="politicos-status">
          Esa persona no está en la nómina del 5 de diciembre de 2026.
        </p>
      ) : null}
      {person ? <Profile key={person.id} person={person} /> : null}
    </section>
  );
}

function Profile({ person }: { person: Politician }) {
  const [broken, setBroken] = useState(false);
  const { hash } = useLocation();
  const chatRef = useRef<HTMLElement>(null);
  const beforeChatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (hash !== '#chat' || !beforeChatRef.current) return;
    const scrollToChat = () => chatRef.current?.scrollIntoView();
    scrollToChat();

    // Profile panels and X embeds can move the anchor after the first scroll.
    const observer = new ResizeObserver(scrollToChat);
    observer.observe(beforeChatRef.current);
    const input = new AbortController();
    const stopFollowing = () => {
      observer.disconnect();
      input.abort();
    };
    for (const event of ['wheel', 'pointerdown', 'keydown']) {
      window.addEventListener(event, stopFollowing, { passive: true, signal: input.signal });
    }
    return stopFollowing;
  }, [hash]);

  const facts = [
    person.nacimiento ? ['Nacimiento', formatDay(person.nacimiento)] : null,
    person.sexo ? ['Sexo', person.sexo] : null,
    person.distrito ? ['Distrito', person.distrito] : null,
    person.circunscripcion ? ['Circunscripción', person.circunscripcion] : null,
    person.region ? ['Región', person.region] : null,
    person.periodo ? ['Período', person.periodo] : null,
    person.comite ? ['Comité', person.comite] : null,
    person.subrogante ? ['Situación', 'Subrogante'] : null,
  ].filter((fact): fact is [string, string] => fact !== null);

  return (
    <article className="profile">
      <div className="profile-photo" style={{ borderColor: person.color }}>
        {person.foto && !broken ? (
          <img
            src={person.foto}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setBroken(true)}
          />
        ) : (
          <span>{person.label.slice(0, 1)}</span>
        )}
      </div>
      <div>
        <p className="profile-kicker">{person.partyName}</p>
        <h1>{person.nombre}</h1>
        <p className="profile-role">{person.cargo}</p>
        <p className="profile-party">
          {person.partyLogo ? <img src={person.partyLogo} alt="" /> : null}
          <span>{person.partyName}</span>
        </p>
        <p className="profile-bio">{person.blurb}</p>
        {person.nota ? <p className="profile-note">{person.nota}</p> : null}
        {facts.length > 0 ? (
          <dl className="facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {person.ficha ? (
          <p className="profile-link">
            <a href={person.ficha} target="_blank" rel="noreferrer">
              Ficha pública
            </a>
          </p>
        ) : null}
        <p className="profile-link">
          <Link to="#chat">Ir al chat</Link>
        </p>
        <div ref={beforeChatRef}>
          {person.rol === 'diputado' || person.rol === 'senador' ? (
            <>
              <AttendanceSection personId={person.id} />
              <ProfileVotes subject="politicos" id={person.id} />
              <PatrimonySection personId={person.id} />
            </>
          ) : null}
          <XPublications personId={person.id} />
          <NewsSection apiBase={apiBase} personId={person.id} />
          <PollsSection apiBase={apiBase} personId={person.id} />
        </div>
        <section className="profile-chat" id="chat" ref={chatRef} aria-labelledby="profile-chat-title">
          <h2 id="profile-chat-title">Chat</h2>
          <ChatConversation personId={person.id} />
        </section>
      </div>
    </article>
  );
}
function AttendanceSection({ personId }: { personId: string }) {
  const [attendance, setAttendance] = useState<CongressAttendance | null | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    setAttendance(undefined);
    fetch(`${apiBase}/politicos/${encodeURIComponent(personId)}/asistencias`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 404) return null;
        if (!response.ok) throw new Error('Error al consultar la asistencia.');
        return congressAttendanceSchema.parse(await response.json());
      })
      .then((result) => {
        if (!controller.signal.aborted) setAttendance(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAttendance(null);
      });
    return () => controller.abort();
  }, [personId]);

  if (attendance === undefined) {
    return <p className="profile-note">Cargando asistencia…</p>;
  }
  if (!attendance) {
    return (
      <p className="profile-note" role="status">
        No hay asistencia indexada para este perfil.
      </p>
    );
  }

  return (
    <section className="profile-attendance" aria-label="Asistencia al Congreso">
      <h2>Asistencia a sala</h2>
      <p className="profile-note">
        Resumen desde Ficha Pública, con datos de {attendance.officialSource}.
      </p>
      <div className="attendance-stats">
        <div>
          <strong>{formatRate(attendance.rate)}</strong>
          <span>Presente</span>
          <small>
            {attendance.present} de {attendance.computable}
          </small>
        </div>
        <div>
          <strong>{attendance.justified}</strong>
          <span>Justificadas</span>
        </div>
        <div>
          <strong>{attendance.absent}</strong>
          <span>Sin justificación</span>
        </div>
      </div>
      {attendance.months.length ? (
        <table className="attendance-months">
          <thead>
            <tr>
              <th>Mes</th>
              <th>Presente</th>
              <th>Justificado</th>
              <th>Ausente</th>
            </tr>
          </thead>
          <tbody>
            {attendance.months.map((month) => (
              <tr key={month.month}>
                <td>{monthLabel(month.month)}</td>
                <td>{month.present}</td>
                <td>{month.justified}</td>
                <td>{month.absent}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {attendance.justifications.length ? (
        <ul className="attendance-justifications">
          {attendance.justifications.map((item) => (
            <li key={item.reason}>
              {item.reason}: {item.sessions}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="profile-link">
        <a href={attendance.sourceUrl} target="_blank" rel="noreferrer">
          Ver en Ficha Pública
        </a>
      </p>
    </section>
  );
}

function XPublications({ personId }: { personId: string }) {
  const [posts, setPosts] = useState<CuratedXPost[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setPosts([]);
    setError(false);
    fetch(`${apiBase}/politicos/${encodeURIComponent(personId)}/publicaciones`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Error al consultar las publicaciones.');
        return curatedXPostSchema.array().parse(await response.json());
      })
      .then((result) => {
        if (!controller.signal.aborted) setPosts(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [personId]);

  if (error)
    return (
      <p className="profile-note" role="status">
        No se pudieron cargar las publicaciones de X.
      </p>
    );
  if (!posts.length) return null;
  return (
    <section className="profile-publications" aria-label="Publicaciones de X">
      <h2>Publicaciones de X</h2>
      {posts.map((post) => (
        <XPostCard key={post.postId} post={post} />
      ))}
    </section>
  );
}
