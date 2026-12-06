import type { Group } from "../../types/social.ts";
import { plural, useLoad } from "../gamification/socialShared.tsx";
import { useAccount } from "../gamification/useAccount.ts";

/** Короткий вход в группы на странице профиля: кабинет преподавателя — на вкладке «Группы», ученик попадает сюда по ссылке. */
function Content({ base }: { base: string }) {
  const { account, state } = useAccount();
  const list = useLoad(() => account.client!.groups().then((result) => result.groups));
  const isTeacher = state.me?.role === "teacher" || state.me?.role === "admin";
  const groups: Group[] = list.data ?? [];
  const teaching = groups.filter((group) => group.role === "teacher" && !group.archived);
  const learning = groups.filter((group) => group.role === "student");
  const href = (id?: string) => `${base}groups/${id ? `?g=${encodeURIComponent(id)}` : ""}`;

  // Ученику без групп карточка не нужна: вход в группу происходит по ссылке преподавателя.
  if (list.loading || (!isTeacher && !learning.length)) return null;

  const students = teaching.reduce((sum, group) => sum + (group.studentCount ?? 0), 0);

  return (
    <section className="profile-panel" aria-label="Мои группы">
      <header className="panel-heading">
        <p className="eyebrow">{isTeacher ? "Для преподавателя" : "Занятия"}</p>
        <h2>Мои группы</h2>
      </header>
      {isTeacher && (
        <p className="panel-text">
          {teaching.length
            ? `Вы ведёте ${teaching.length} ${plural(teaching.length, "группу", "группы", "групп")}, в них ${students} ${plural(students, "ученик", "ученика", "учеников")}.`
            : "Создайте группу, отправьте ученикам ссылку-приглашение и открывайте для них общие доски."}
        </p>
      )}
      {learning.length > 0 && (
        <ul className="profile-groups">
          {learning.map((group) => (
            <li key={group.id}>
              <a href={href(group.id)}>{group.title}</a>
              {group.teachers.length > 0 && <span> · {group.teachers.join(", ")}</span>}
            </li>
          ))}
        </ul>
      )}
      <a className="primary-button" href={href()}>{isTeacher ? "Открыть группы" : "Все группы"} <span>→</span></a>
    </section>
  );
}

export default function ProfileGroupsCard({ base }: { base: string }) {
  const { state } = useAccount();
  if (state.status !== "online") return null;
  return <Content base={base} />;
}
