import { ArrowRight, ExternalLink, FolderOpen } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import type { PluginTask } from '../../../../../shared/plugins/workers/plugin-task-source-protocol'

function RowAction({
  label,
  onClick,
  children
}: {
  label: string
  onClick: (event: React.MouseEvent) => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label={label} onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

function TaskMetadata({ task }: { task: PluginTask }): React.JSX.Element | null {
  const t = useTranslate()
  if (!task.dueDate && !task.urgent && !task.statusLabel && task.tags.length === 0) {
    return null
  }
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      {task.urgent ? (
        <Badge variant="warning">{t('auto.components.PluginTaskSource.urgent', 'Urgent')}</Badge>
      ) : null}
      {task.statusLabel ? <span>{task.statusLabel}</span> : null}
      {task.dueDate ? <span>{task.dueDate}</span> : null}
      {task.tags.map((tag) => (
        <Badge key={tag} variant="referenceLabel">
          {tag}
        </Badge>
      ))}
    </div>
  )
}

export function PluginTaskRows({
  tasks,
  pendingId,
  onSetCompleted,
  onSetSubtaskCompleted,
  onStartWorkspace,
  onOpenWorkspace,
  onOpenTask
}: {
  tasks: readonly PluginTask[]
  pendingId: string | null
  onSetCompleted: (taskId: string, completed: boolean) => void
  onSetSubtaskCompleted: (taskId: string, subtaskId: string, completed: boolean) => void
  onStartWorkspace: (task: PluginTask) => void
  onOpenWorkspace: (task: PluginTask) => void
  onOpenTask: (task: PluginTask) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="divide-y divide-border/50">
      {tasks.map((task) => {
        const completed = task.status === 'completed'
        return (
          <div key={task.id} className="flex items-start gap-3 rail-page-row-gutter py-2.5">
            {task.readOnly ? (
              <span className="size-4 flex-none" />
            ) : (
              <Checkbox
                className="mt-0.5"
                checked={completed}
                disabled={pendingId === task.id}
                aria-label={
                  completed
                    ? t('auto.components.PluginTaskSource.reopenLabel', 'Reopen {{value0}}', {
                        value0: task.title
                      })
                    : t('auto.components.PluginTaskSource.completeLabel', 'Complete {{value0}}', {
                        value0: task.title
                      })
                }
                onCheckedChange={(checked) => onSetCompleted(task.id, checked === true)}
              />
            )}
            <div className="min-w-0 flex-1">
              <button
                type="button"
                className={cn(
                  'text-left text-sm text-foreground hover:underline focus-visible:underline focus-visible:outline-none',
                  completed && 'text-muted-foreground line-through'
                )}
                onClick={() => onOpenTask(task)}
              >
                {task.title}
              </button>
              {task.description ? (
                <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                  {task.description}
                </p>
              ) : null}
              <TaskMetadata task={task} />
              {task.subtasks.length > 0 ? (
                <div className="mt-2 space-y-1.5 border-l border-border pl-3">
                  {task.subtasks.map((subtask) => (
                    <label key={subtask.id} className="flex items-center gap-2 text-xs">
                      <Checkbox
                        checked={subtask.completed}
                        disabled={task.readOnly || pendingId === `${task.id}/${subtask.id}`}
                        onCheckedChange={(checked) =>
                          onSetSubtaskCompleted(task.id, subtask.id, checked === true)
                        }
                      />
                      <span
                        className={cn(subtask.completed && 'text-muted-foreground line-through')}
                      >
                        {subtask.title}
                      </span>
                    </label>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="flex flex-none items-center gap-1">
              {task.workspace ? (
                <RowAction
                  label={
                    task.workspace.name
                      ? t(
                          'auto.components.PluginTaskSource.openNamedWorkspace',
                          'Open workspace {{value0}}',
                          { value0: task.workspace.name }
                        )
                      : t('auto.components.PluginTaskSource.openWorkspace', 'Open workspace')
                  }
                  onClick={() => onOpenWorkspace(task)}
                >
                  <FolderOpen className="size-3.5" />
                </RowAction>
              ) : (
                <RowAction
                  label={t('auto.components.TaskPage.9497f2787c', 'Start workspace')}
                  onClick={() => onStartWorkspace(task)}
                >
                  <ArrowRight className="size-3.5" />
                </RowAction>
              )}
              {task.url ? (
                <RowAction
                  label={t('auto.components.PluginTaskSource.openInBrowser', 'Open in browser')}
                  onClick={(event) => task.url && openAppHttpLink(task.url, { event })}
                >
                  <ExternalLink className="size-3.5" />
                </RowAction>
              ) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}
