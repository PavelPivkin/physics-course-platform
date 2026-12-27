export function HomeworkStatementDock({ title, statement }: { title: string; statement: string }) {
  return (
    <article className="homework-statement-card">
      <h2 className="text-xl leading-snug">{title}</h2>
      {statement && statement !== title && (
        <p className="whitespace-pre-wrap text-base leading-relaxed">{statement}</p>
      )}
    </article>
  );
}
