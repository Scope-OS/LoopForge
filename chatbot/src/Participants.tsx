import React, { useEffect, useRef } from "react";
import { confirmationCaption, type ApiMessageLike } from "./api";
import { uiText } from "./display-copy.js";

export interface ParticipantUserLike {
  id?: string | number | null;
  loginName?: string | null;
  chineseName?: string | null;
}

export interface ParticipantMessageLike extends ApiMessageLike {
  authorId?: string | number | null;
  authorName?: string | null;
}

export interface ParticipantsSessionLike {
  id?: string;
  shared?: boolean;
  userId?: string | number | null;
  participants?: Array<{ id?: string | number | null; name?: string | null }> | null;
  messages?: ParticipantMessageLike[];
  unknownParticipants?: boolean;
}

export interface ParticipantPerson {
  id?: string | number | null;
  loginName?: string;
  name: string;
}

export interface ParticipantsProps {
  session?: ParticipantsSessionLike | null;
  users?: ParticipantUserLike[];
  compact?: boolean;
}

const MAX_FACES = 3;

export function authorFor(
  message: { authorId?: string | number | null; authorName?: string | null },
  session?: ParticipantsSessionLike | null,
  users: ParticipantUserLike[] = [],
): ParticipantPerson {
  const id = message.authorId || (!session?.shared ? session?.userId : 0);
  const user = users.find((u) => u.id === id);
  return {
    id,
    loginName:
      user?.loginName ||
      (message.authorName && !message.authorName.startsWith("用户 ")
        ? message.authorName
        : ""),
    name:
      user?.chineseName ||
      user?.loginName ||
      message.authorName ||
      (id ? uiText(`用户 ${id}`, `User ${id}`) : uiText("历史发言人未记录", "Unrecorded speaker")),
  };
}

export function Avatar({
  person,
  className = "",
}: {
  person: ParticipantPerson;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      className={`human-avatar${className ? ` ${className}` : ""}`}
      aria-hidden="true"
      data-i18n-skip=""
    >
      <span>{person.name?.[0]?.toUpperCase() || "?"}</span>
      {person.loginName ? (
        <img
          src={`/api/auth/photo/100/${encodeURIComponent(person.loginName)}.png`}
          alt=""
          loading="lazy"
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
      ) : null}
    </span>
  );
}

export function peopleFor(
  session: ParticipantsSessionLike | null | undefined,
  users: ParticipantUserLike[] = [],
): ParticipantPerson[] {
  let rows = session?.participants;
  if (!rows) {
    const seen = new Set<string | number>();
    rows = (session?.messages || []).flatMap((m, i, all) => {
      if (m.role !== "user" || m.trigger || confirmationCaption(m, all[i - 1]))
        return [];
      const p = authorFor(m, session, users);
      if (!p.id || seen.has(p.id)) return [];
      seen.add(p.id);
      return [{ id: p.id, name: m.authorName }];
    });
  }
  return rows.map((p) =>
    authorFor({ authorId: p.id, authorName: p.name }, session, users),
  );
}

export default function Participants({
  session,
  users,
  compact = false,
}: ParticipantsProps): React.JSX.Element | null {
  const popover = useRef<HTMLDetailsElement | null>(null);
  const people = peopleFor(session, users);
  const unknown = session?.unknownParticipants;
  const hasPeople = !!(people.length || unknown);
  useEffect(() => {
    const details = popover.current;
    if (compact || !details) return undefined;

    const close = (): void => { details.open = false; };
    const outside = (event: Event): void => {
      if (!(event.target instanceof Node) || !details.contains(event.target)) close();
    };
    const keydown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || !details.open) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      details.querySelector("summary")?.focus();
    };
    const documents: Document[] = [document];
    try {
      if (window.parent !== window) documents.push(window.parent.document);
    } catch {}
    for (const ownerDocument of documents) {
      ownerDocument.addEventListener("pointerdown", outside, true);
      ownerDocument.addEventListener("click", outside, true);
      ownerDocument.addEventListener("focusin", outside, true);
      ownerDocument.addEventListener("keydown", keydown, true);
    }
    window.addEventListener("blur", close);
    return () => {
      close();
      for (const ownerDocument of documents) {
        ownerDocument.removeEventListener("pointerdown", outside, true);
        ownerDocument.removeEventListener("click", outside, true);
        ownerDocument.removeEventListener("focusin", outside, true);
        ownerDocument.removeEventListener("keydown", keydown, true);
      }
      window.removeEventListener("blur", close);
    };
  }, [compact, session?.id, hasPeople]);
  if (!hasPeople) return null;
  const label = uiText(
    `${people.length} 人发过言${unknown ? "，部分历史发言人未记录" : ""}`,
    `${people.length} ${people.length === 1 ? "participant" : "participants"}${unknown ? ", some earlier speakers unrecorded" : ""}`,
  );
  const shown: ParticipantPerson[] = people.length
    ? people.slice(0, MAX_FACES)
    : [{ id: 0, name: "?" }];
  const hidden = Math.max(0, people.length - shown.length);
  const faces = (
    <>
      {shown.map((p, index) => (
        <Avatar
          key={p.id ?? `face-${index}`}
          person={p}
          className={index ? "is-stacked" : ""}
        />
      ))}
      {hidden || unknown ? (
        <span className="participant-count">+{hidden || "?"}</span>
      ) : null}
    </>
  );
  if (compact)
    return (
      <span
        className="session-people"
        title={uiText(`${label}：${people.map((p) => p.name).join("、")}`, `${label}: ${people.map((p) => p.name).join(", ")}`)}
        aria-label={uiText(`${label}：${people.map((p) => p.name).join("、")}`, `${label}: ${people.map((p) => p.name).join(", ")}`)}
      >
        {faces}
      </span>
    );
  return (
    <details ref={popover} className="conversation-people">
      <summary aria-label={uiText(`查看会话参与人，${label}`, `View conversation participants (${label})`)} title={label}>
        {faces}
      </summary>
      <div className="people-popover">
        <strong>{label}</strong>
        {people.map((p) => (
          <div key={p.id}>
            <Avatar person={p} />
            <span data-i18n-skip="">
              {p.name}
              {p.loginName && p.name !== p.loginName ? (
                <small>{p.loginName}</small>
              ) : null}
            </span>
          </div>
        ))}
        {unknown ? <p>部分历史消息没有记录发言人。</p> : null}
      </div>
    </details>
  );
}
