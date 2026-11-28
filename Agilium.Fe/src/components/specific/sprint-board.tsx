import * as React from "react";
import { Link } from "@tanstack/react-router";
import { ApiError } from "../../services/http-client";
import {
  SprintState,
  WORKFLOW_STATUS_LABELS,
  WorkflowStateType,
  type BoardCardDto,
  type BoardColumnDto,
  type BoardDto,
} from "../../services/sprints-api";
import {
  useAssignSprintItem,
  useBacklog,
  useUnassignSprintItem,
  useUpdateSprintItemState,
} from "../../services/sprints-queries";

const STATUS_CLASSES: Record<WorkflowStateType, string> = {
  [WorkflowStateType.ToDo]: "bg-gray-100 text-gray-700",
  [WorkflowStateType.Active]: "bg-blue-100 text-blue-700",
  [WorkflowStateType.Done]: "bg-emerald-100 text-emerald-700",
};

const ITEM_TYPE_LABELS: Record<number, string> = { 1: "Task", 2: "Bug" };

function errorMessage(error: unknown): string | null {
  if (!error) return null;
  return error instanceof ApiError ? error.message : "Operace se nezdařila.";
}

/** A row of the board: one user story (or the cards that belong to no story) with the status derived for this sprint. */
type StoryRow = { storyId: number | null; title: string; status: WorkflowStateType | null; isGeneric: boolean };
type FeatureGroup = { key: string; title: string; status: WorkflowStateType | null; rows: StoryRow[] };

function buildGroups(board: BoardDto): FeatureGroup[] {
  const groups: FeatureGroup[] = board.features.map((feature) => ({
    key: `f${feature.itemId}`,
    title: feature.title,
    status: feature.status,
    rows: feature.children.map((story) => ({
      storyId: story.itemId,
      title: story.title,
      status: story.status,
      isGeneric: story.isGeneric,
    })),
  }));

  // Defensive: cards without a user story still have to be visible somewhere.
  const hasOrphans = board.columns.some((c) => c.cards.some((card) => card.userStoryId === null));
  if (hasOrphans)
    groups.push({
      key: "none",
      title: "Bez featury",
      status: null,
      rows: [{ storyId: null, title: "Bez user story", status: null, isGeneric: false }],
    });
  return groups;
}

/**
 * Kanban board of one sprint as a matrix: rows = user stories (grouped under their feature),
 * columns = project workflow states, cells = tasks / bugs of that story in that state.
 */
export function SprintBoard({ projectId, board }: { projectId: number; board: BoardDto }) {
  const sprintId = board.sprint.id;
  const readOnly = board.sprint.state === SprintState.Completed;
  const move = useUpdateSprintItemState(sprintId);
  const unassign = useUnassignSprintItem(projectId);
  const [dragging, setDragging] = React.useState<BoardCardDto | null>(null);
  const [dragOverCell, setDragOverCell] = React.useState<string | null>(null);

  function moveCard(itemId: number, column: BoardColumnDto) {
    const current = board.columns.find((c) => c.cards.some((card) => card.itemId === itemId));
    if (current && current.id !== column.id) move.mutate({ itemId, workflowStateId: column.id });
  }

  const groups = React.useMemo(() => buildGroups(board), [board]);
  const error = errorMessage(move.error) ?? errorMessage(unassign.error);

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      {groups.length === 0 ? (
        <p className="text-sm text-gray-500">Sprint zatím neobsahuje žádné tasky ani bugy.</p>
      ) : (
        <div className="overflow-x-auto pb-2">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 z-10 min-w-48 border-b border-gray-300 bg-white p-2 text-left font-semibold text-gray-800"
                >
                  User story
                </th>
                {board.columns.map((column) => (
                  <th
                    key={column.id}
                    scope="col"
                    className="min-w-60 border-b border-l border-gray-300 bg-gray-50 p-2 text-left font-semibold text-gray-800"
                  >
                    <span className="flex items-center justify-between">
                      <span>{column.title}</span>
                      <span className="rounded-full bg-white px-2 text-xs font-normal text-gray-500">
                        {column.cards.length}
                      </span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group.key}>
                <tr>
                  <th
                    scope="rowgroup"
                    colSpan={board.columns.length + 1}
                    className="border-b border-gray-300 bg-slate-100 p-2 text-left font-semibold text-gray-900"
                  >
                    <span className="flex items-center gap-2">
                      <span>{group.title}</span>
                      {group.status !== null && <StatusBadge status={group.status} />}
                    </span>
                  </th>
                </tr>
                {group.rows.map((row) => (
                  <tr key={row.storyId ?? "none"}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-b border-gray-200 bg-white p-2 pl-5 text-left align-top font-medium text-gray-800"
                    >
                      <span className="flex flex-wrap items-center gap-2">
                        <span className={row.isGeneric ? "italic" : ""}>{row.title}</span>
                        {row.status !== null && <StatusBadge status={row.status} />}
                      </span>
                    </th>
                    {board.columns.map((column) => {
                      const cellKey = `${row.storyId ?? "none"}-${column.id}`;
                      const cards = column.cards.filter((card) => card.userStoryId === row.storyId);
                      // A card moves between columns only; its story (row) stays the same.
                      const accepts = !readOnly && dragging !== null && dragging.userStoryId === row.storyId;
                      return (
                        <td
                          key={column.id}
                          aria-label={`${row.title} – ${column.title}`}
                          onDragOver={(e) => {
                            if (!accepts) return;
                            e.preventDefault();
                            setDragOverCell(cellKey);
                          }}
                          onDragLeave={() => setDragOverCell((key) => (key === cellKey ? null : key))}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragOverCell(null);
                            const itemId = Number(e.dataTransfer.getData("text/plain"));
                            if (accepts && Number.isInteger(itemId)) moveCard(itemId, column);
                          }}
                          className={`border-b border-l border-gray-200 p-2 align-top ${
                            dragOverCell === cellKey ? "bg-blue-50" : "bg-gray-50/50"
                          }`}
                        >
                          <ul className="space-y-2">
                            {cards.map((card) => (
                              <KanbanCard
                                key={card.itemId}
                                projectId={projectId}
                                card={card}
                                columns={board.columns}
                                currentColumnId={column.id}
                                readOnly={readOnly}
                                onDragStart={() => setDragging(card)}
                                onDragEnd={() => {
                                  setDragging(null);
                                  setDragOverCell(null);
                                }}
                                onMove={(target) => moveCard(card.itemId, target)}
                                onUnassign={() => unassign.mutate({ sprintId, itemId: card.itemId })}
                              />
                            ))}
                          </ul>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}

      {!readOnly && <BacklogPanel projectId={projectId} sprintId={sprintId} />}
    </div>
  );
}

function KanbanCard({
  projectId,
  card,
  columns,
  currentColumnId,
  readOnly,
  onDragStart,
  onDragEnd,
  onMove,
  onUnassign,
}: {
  projectId: number;
  card: BoardCardDto;
  columns: BoardColumnDto[];
  currentColumnId: number;
  readOnly: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMove: (column: BoardColumnDto) => void;
  onUnassign: () => void;
}) {
  return (
    <li
      draggable={!readOnly}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", String(card.itemId));
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={`rounded border border-gray-200 bg-white p-2 text-sm shadow-sm ${readOnly ? "" : "cursor-grab"}`}
    >
      <div className="flex items-start justify-between gap-2">
        <Link
          to="/projects/$id/items/$itemId"
          params={{ id: String(projectId), itemId: String(card.itemId) }}
          className="font-medium text-blue-700 hover:underline"
          draggable={false}
        >
          {card.title}
        </Link>
        <span className="shrink-0 rounded bg-gray-100 px-1.5 text-xs text-gray-600">
          {ITEM_TYPE_LABELS[card.type] ?? "?"}
        </span>
      </div>
      {card.assigneeName && <p className="mt-1 text-xs text-gray-500">👤 {card.assigneeName}</p>}

      {!readOnly && (
        <div className="mt-2 flex items-center gap-2">
          {/* Keyboard / touch alternative to drag & drop. */}
          <select
            aria-label={`Přesunout kartu ${card.title}`}
            value={currentColumnId}
            onChange={(e) => {
              const target = columns.find((c) => c.id === Number(e.target.value));
              if (target) onMove(target);
            }}
            className="min-w-0 flex-1 rounded border border-gray-300 px-1 py-0.5 text-xs"
          >
            {columns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <button type="button" onClick={onUnassign} className="text-xs text-red-600 hover:underline">
            Odebrat
          </button>
        </div>
      )}
    </li>
  );
}

function StatusBadge({ status }: { status: WorkflowStateType }) {
  return (
    <span className={`rounded px-1.5 text-xs font-medium ${STATUS_CLASSES[status]}`}>
      {WORKFLOW_STATUS_LABELS[status]}
    </span>
  );
}

/** Tasks / bugs of the project that can be put into this sprint (an item belongs to exactly one sprint). */
function BacklogPanel({ projectId, sprintId }: { projectId: number; sprintId: number }) {
  const { data, isLoading } = useBacklog(projectId);
  const assign = useAssignSprintItem(projectId);
  const candidates = (data?.items ?? []).filter((i) => i.sprintId !== sprintId);

  return (
    <section aria-label="Přidat do sprintu">
      <h2 className="mb-2 font-semibold text-gray-800">Přidat do sprintu</h2>
      {errorMessage(assign.error) && (
        <p role="alert" className="mb-2 text-sm text-red-600">
          {errorMessage(assign.error)}
        </p>
      )}
      {isLoading && <p className="text-sm text-gray-500">Načítání…</p>}
      {!isLoading && candidates.length === 0 && (
        <p className="text-sm text-gray-500">Žádné další tasky ani bugy k přidání.</p>
      )}
      <ul className="space-y-1">
        {candidates.map((item) => (
          <li key={item.id} className="flex items-center gap-2 rounded border border-gray-200 px-2 py-1 text-sm">
            <span className="rounded bg-gray-100 px-1.5 text-xs text-gray-600">
              {ITEM_TYPE_LABELS[item.type] ?? "?"}
            </span>
            <span className="font-medium">{item.title}</span>
            {item.userStoryTitle && <span className="text-xs text-gray-500">({item.userStoryTitle})</span>}
            {item.sprintTitle && (
              <span className="text-xs text-amber-600">je ve sprintu „{item.sprintTitle}“ – přidáním se přesune</span>
            )}
            <button
              type="button"
              disabled={assign.isPending}
              onClick={() => assign.mutate({ sprintId, itemId: item.id })}
              className="ml-auto rounded border border-gray-300 px-2 py-0.5 text-xs hover:bg-gray-50 disabled:opacity-40"
            >
              Přidat
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
