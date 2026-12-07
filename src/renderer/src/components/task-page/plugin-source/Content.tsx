import { useState } from 'react'
import { AlertCircle, Info, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { RailPageScroll } from '@/components/rail-page/RailPage'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { executePluginCommand } from '@/lib/plugins/commands/plugin-command-execution'
import {
  usePluginTaskSources,
  type ActivePluginTaskSource
} from '@/store/plugins/task-sources/plugin-task-sources'
import type { appStoreActions } from '@/store/actions'
import {
  isPluginTaskSourceId,
  type TaskPageSource
} from '../../../../../shared/work-items/task-page-source'
import { getLinkedWorkItemSuggestedName } from '../../../../../shared/workspace/naming/workspace-name'
import type {
  PluginTask,
  PluginTaskSourceSnapshot,
  PluginTaskUpdate
} from '../../../../../shared/plugins/workers/plugin-task-source-protocol'
import { usePluginTaskSource } from './use-plugin-task-source'
import { PluginTaskRows } from './TaskRows'
import { PluginTaskDrawer } from './TaskDrawer'
import { openPluginTaskWorkspace } from './plugin-task-workspace-link'

function SetupNotice({
  source,
  setup
}: {
  source: ActivePluginTaskSource
  setup: PluginTaskSourceSnapshot['setup']
}): React.JSX.Element {
  const t = useTranslate()
  const command = setup?.command
    ? source.pluginCommands.find((candidate) => candidate.id === setup.command)
    : undefined
  return (
    <div className="px-4 py-12 text-center">
      <p className="text-base font-medium text-foreground">
        {t('auto.components.PluginTaskSource.setupTitle', 'Set up {{value0}}', {
          value0: source.title
        })}
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        {setup?.message ??
          t(
            'auto.components.PluginTaskSource.setupFallback',
            'Finish setting up the {{value0}} plugin, then refresh.',
            { value0: source.pluginName }
          )}
      </p>
      {command ? (
        <Button
          className="mt-4"
          size="sm"
          onClick={() => {
            void executePluginCommand(
              { ...command, pluginKey: source.pluginKey },
              'plugin-palette'
            ).catch(() => {
              toast.error(t('auto.App.pluginCommandFailed', 'Could not run the plugin command.'))
            })
          }}
        >
          {setup?.actionLabel ?? command.title}
        </Button>
      ) : null}
    </div>
  )
}

function CreateTaskForm({
  choices,
  creating,
  onCreate
}: {
  choices: PluginTaskSourceSnapshot['groupChoices']
  creating: boolean
  onCreate: (input: {
    title: string
    groupId?: string
    dueString?: string
    urgent?: boolean
  }) => Promise<boolean>
}): React.JSX.Element {
  const t = useTranslate()
  const [title, setTitle] = useState('')
  const [dueString, setDueString] = useState('')
  const [urgent, setUrgent] = useState(false)
  const [groupId, setGroupId] = useState<string | undefined>(undefined)
  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) {
      return
    }
    const created = await onCreate({
      title: trimmed,
      ...(groupId ? { groupId } : {}),
      ...(dueString.trim() ? { dueString: dueString.trim() } : {}),
      ...(urgent ? { urgent: true } : {})
    })
    if (created) {
      setTitle('')
      setDueString('')
      setUrgent(false)
    }
  }
  return (
    <form
      className="flex flex-none flex-wrap items-center gap-2 border-b border-border/50 rail-page-row-gutter py-2"
      onSubmit={submit}
    >
      <Input
        className="h-7 min-w-48 flex-1"
        value={title}
        placeholder={t('auto.components.PluginTaskSource.addPlaceholder', 'Add a task')}
        aria-label={t('auto.components.PluginTaskSource.taskTitle', 'Task title')}
        onChange={(event) => setTitle(event.target.value)}
      />
      {choices.length > 0 ? (
        <Select value={groupId ?? ''} onValueChange={(value) => setGroupId(value || undefined)}>
          <SelectTrigger
            size="xs"
            className="w-40"
            aria-label={t('auto.components.PluginTaskSource.group', 'Group')}
          >
            <SelectValue placeholder={t('auto.components.PluginTaskSource.group', 'Group')} />
          </SelectTrigger>
          <SelectContent>
            {choices.map((choice) => (
              <SelectItem key={choice.id} value={choice.id}>
                {choice.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <Input
        className="h-7 w-32"
        value={dueString}
        placeholder={t('auto.components.PluginTaskSource.dueDate', 'Due date')}
        aria-label={t('auto.components.PluginTaskSource.dueDate', 'Due date')}
        onChange={(event) => setDueString(event.target.value)}
      />
      <label className="flex h-7 items-center gap-2 px-1 text-xs text-muted-foreground">
        <Checkbox checked={urgent} onCheckedChange={(checked) => setUrgent(checked === true)} />
        {t('auto.components.PluginTaskSource.urgent', 'Urgent')}
      </label>
      <Button size="sm" type="submit" disabled={creating || !title.trim()}>
        {creating
          ? t('auto.components.PluginTaskSource.adding', 'Adding…')
          : t('auto.components.PluginTaskSource.add', 'Add')}
      </Button>
    </form>
  )
}

function PluginTaskSourceView({
  source,
  openModal
}: {
  source: ActivePluginTaskSource
  openModal: PluginTaskSourceContentModel['openModal']
}): React.JSX.Element {
  const t = useTranslate()
  const state = usePluginTaskSource(source)
  const { snapshot } = state
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const openTask =
    openTaskId === null
      ? null
      : (snapshot?.groups.flatMap((group) => group.tasks).find((task) => task.id === openTaskId) ??
        null)
  const updateTask = (task: PluginTask, update: PluginTaskUpdate): Promise<boolean> =>
    state.updateTask(task.id, update)

  const startWorkspace = (task: PluginTask): void => {
    openModal('new-workspace-composer', {
      prefilledName: getLinkedWorkItemSuggestedName(task),
      telemetrySource: 'sidebar'
    })
  }
  const openWorkspace = (task: PluginTask): void => {
    if (task.workspace && !openPluginTaskWorkspace(task.workspace.id)) {
      toast.error(
        t(
          'auto.components.PluginTaskSource.workspaceMissing',
          'This task’s workspace is not in this window. Start a new one instead.'
        )
      )
    }
  }

  if (!snapshot && state.loading) {
    return (
      <div className="flex items-center justify-center py-14">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="flex min-h-0 max-h-full flex-col overflow-hidden bg-background">
      <div className="flex flex-none items-center justify-between gap-3 border-b border-border/50 rail-page-row-gutter py-2 text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
        <span className="min-w-0 truncate">{snapshot?.accountLabel ?? source.title}</span>
        <div className="flex items-center gap-2 normal-case tracking-normal">
          {snapshot?.configured !== false ? (
            <span className="text-xs">
              {t('auto.components.PluginTaskSource.taskCount', '{{value0}} tasks', {
                value0: state.taskCount
              })}
            </span>
          ) : null}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('auto.components.PluginTaskSource.refresh', 'Refresh {{value0}}', {
              value0: source.title
            })}
            disabled={state.loading}
            onClick={() => void state.refresh()}
          >
            <RefreshCw className={state.loading ? 'size-3.5 animate-spin' : 'size-3.5'} />
          </Button>
        </div>
      </div>

      {state.error ? (
        <div className="flex flex-none items-center gap-2 border-b border-border/50 rail-page-row-gutter py-2 text-xs text-destructive">
          <AlertCircle className="size-3.5 flex-none" />
          <span className="min-w-0 flex-1">{state.error}</span>
          <Button variant="ghost" size="xs" onClick={state.dismissError}>
            {t('auto.components.PluginTaskSource.dismiss', 'Dismiss')}
          </Button>
        </div>
      ) : null}

      {snapshot?.notice ? (
        <div className="flex flex-none items-center gap-2 border-b border-border/50 rail-page-row-gutter py-2 text-xs text-muted-foreground">
          <Info className="size-3.5 flex-none" />
          <span className="min-w-0 flex-1">{snapshot.notice}</span>
        </div>
      ) : null}

      {snapshot && snapshot.configured === false ? (
        <SetupNotice source={source} setup={snapshot.setup} />
      ) : snapshot ? (
        <>
          {snapshot.canCreate ? (
            <CreateTaskForm
              choices={snapshot.groupChoices}
              creating={state.creating}
              onCreate={state.createTask}
            />
          ) : null}
          <RailPageScroll className="min-h-0 flex-initial overflow-y-auto scrollbar-sleek">
            {snapshot.groups.every((group) => group.tasks.length === 0) ? (
              <div className="px-4 py-12 text-center">
                <p className="text-base font-medium text-foreground">
                  {t('auto.components.PluginTaskSource.emptyTitle', 'No tasks')}
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  {t(
                    'auto.components.PluginTaskSource.emptyDescription',
                    '{{value0}} has no tasks to show.',
                    { value0: source.title }
                  )}
                </p>
              </div>
            ) : (
              snapshot.groups
                .filter((group) => group.tasks.length > 0)
                .map((group) => (
                  <section key={group.id}>
                    <div className="sticky top-0 z-10 border-b border-border/50 bg-muted/60 rail-page-row-gutter py-1.5 text-[11px] font-semibold text-muted-foreground backdrop-blur-sm">
                      {group.title}
                    </div>
                    <PluginTaskRows
                      tasks={group.tasks}
                      pendingId={state.pendingId}
                      onSetCompleted={(taskId, completed) =>
                        void state.setCompleted(taskId, completed)
                      }
                      onSetSubtaskCompleted={(taskId, subtaskId, completed) =>
                        void state.setSubtaskCompleted(taskId, subtaskId, completed)
                      }
                      onStartWorkspace={startWorkspace}
                      onOpenWorkspace={openWorkspace}
                      onOpenTask={(task) => setOpenTaskId(task.id)}
                    />
                  </section>
                ))
            )}
          </RailPageScroll>
        </>
      ) : null}
      <PluginTaskDrawer
        task={openTask}
        snapshot={snapshot}
        sourceTitle={source.title}
        saving={openTask !== null && state.pendingId === openTask.id}
        error={state.error}
        onClose={() => setOpenTaskId(null)}
        onUpdate={updateTask}
        onStartWorkspace={startWorkspace}
        onOpenWorkspace={openWorkspace}
      />
    </div>
  )
}

export type PluginTaskSourceContentModel = {
  taskSource: TaskPageSource
  openModal: typeof appStoreActions.openModal
}

export function PluginTaskSourceContent({
  model
}: {
  model: PluginTaskSourceContentModel
}): React.JSX.Element | null {
  const { taskSource, openModal } = model
  const pluginTaskSources = usePluginTaskSources()
  if (!isPluginTaskSourceId(taskSource)) {
    return null
  }
  const source = pluginTaskSources.find((entry) => entry.sourceId === taskSource)
  return source ? (
    <PluginTaskSourceView key={source.sourceId} source={source} openModal={openModal} />
  ) : null
}
