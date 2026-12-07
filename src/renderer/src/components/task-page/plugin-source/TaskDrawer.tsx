import { useState } from 'react'
import * as VisuallyHidden from 'radix-ui/visually-hidden'
import { AlertCircle, ArrowRight, ExternalLink, FolderOpen, LoaderCircle, X } from 'lucide-react'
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
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { cn } from '@/lib/class-names'
import { isScreenSubmitShortcut } from '@/lib/keyboard/screen-submit-shortcut'
import { ImeTextarea } from '@/lib/text-input/ime/ime-text-field'
import type {
  PluginTask,
  PluginTaskEditableField,
  PluginTaskSourceSnapshot,
  PluginTaskUpdate
} from '../../../../../shared/plugins/workers/plugin-task-source-protocol'

const NO_GROUP = '__none__'

type Save = (update: PluginTaskUpdate) => Promise<boolean>

export function canEdit(task: PluginTask, field: PluginTaskEditableField): boolean {
  return !task.readOnly && task.editable.includes(field)
}

// Each field keeps its own draft and remounts only when its saved value changes, so saving one
// field never throws away what is being typed in another.
function TitleField({ task, save }: { task: PluginTask; save: Save }): React.JSX.Element {
  const t = useTranslate()
  const [draft, setDraft] = useState(task.title)
  const commit = (): void => {
    const title = draft.trim()
    if (!title) {
      setDraft(task.title)
    } else if (title !== task.title) {
      void save({ title })
    }
  }
  return (
    <ImeTextarea
      value={draft}
      rows={1}
      disabled={!canEdit(task, 'title')}
      aria-label={t('auto.components.PluginTaskSource.taskTitle', 'Task title')}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
      className={cn(
        'scrollbar-sleek block w-full resize-none overflow-hidden rounded-md border border-transparent bg-transparent px-1 py-0 text-[15px] font-semibold leading-tight text-foreground outline-none transition hover:border-border/50 hover:bg-accent/40 focus-visible:border-border focus-visible:bg-background focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-100 disabled:hover:border-transparent disabled:hover:bg-transparent',
        '[field-sizing:content]'
      )}
    />
  )
}

function DueField({ task, save }: { task: PluginTask; save: Save }): React.JSX.Element {
  const t = useTranslate()
  const saved = task.dueValue ?? ''
  // Null shows the saved value: the plugin parses "tomorrow", so it may differ from what was typed.
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <Input
      className="h-7"
      value={draft ?? saved}
      disabled={!canEdit(task, 'dueDate')}
      placeholder={t(
        'auto.components.PluginTaskSource.duePlaceholder',
        'tomorrow, fri, 2026-12-09'
      )}
      aria-label={t('auto.components.PluginTaskSource.dueDate', 'Due date')}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft === null || draft.trim() === saved) {
          setDraft(null)
          return
        }
        void save({ dueString: draft.trim() }).then((ok) => ok && setDraft(null))
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.currentTarget.blur()
        }
      }}
    />
  )
}

function GroupField({
  task,
  snapshot,
  save
}: {
  task: PluginTask
  snapshot: PluginTaskSourceSnapshot
  save: Save
}): React.JSX.Element {
  const t = useTranslate()
  const current = task.groupId ?? null
  const choices = [...snapshot.groupChoices]
  // The task may sit under a group it cannot be moved into, e.g. one it does not own.
  if (current && !choices.some((choice) => choice.id === current)) {
    const title = snapshot.groups.find((group) => group.id === current)?.title ?? current
    choices.unshift({ id: current, title })
  }
  return (
    <Select
      value={current ?? NO_GROUP}
      disabled={!canEdit(task, 'group')}
      onValueChange={(value) => {
        const groupId = value === NO_GROUP ? null : value
        if (groupId !== current) {
          void save({ groupId })
        }
      }}
    >
      <SelectTrigger
        size="xs"
        className="w-full"
        aria-label={t('auto.components.PluginTaskSource.group', 'Group')}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {snapshot.noGroupLabel || current === null ? (
          <SelectItem value={NO_GROUP}>
            {snapshot.noGroupLabel ?? t('auto.components.PluginTaskSource.noGroup', 'None')}
          </SelectItem>
        ) : null}
        {choices.map((choice) => (
          <SelectItem key={choice.id} value={choice.id}>
            {choice.title}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function DescriptionField({
  task,
  sourceTitle,
  save
}: {
  task: PluginTask
  sourceTitle: string
  save: Save
}): React.JSX.Element {
  const t = useTranslate()
  const initial = task.description ?? ''
  const [draft, setDraft] = useState(initial)
  if (task.descriptionTruncated || !canEdit(task, 'description')) {
    return (
      <div className="space-y-2">
        <p className="whitespace-pre-wrap text-sm text-foreground">{initial || '—'}</p>
        {task.descriptionTruncated ? (
          <p className="text-xs text-muted-foreground">
            {t(
              'auto.components.PluginTaskSource.descriptionTruncated',
              'Shortened here. Edit the full description in {{value0}}.',
              { value0: sourceTitle }
            )}
          </p>
        ) : null}
      </div>
    )
  }
  return (
    <ImeTextarea
      value={draft}
      rows={6}
      placeholder={t(
        'auto.components.PluginTaskSource.descriptionPlaceholder',
        'Add a description'
      )}
      aria-label={t('auto.components.PluginTaskSource.description', 'Description')}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== initial) {
          void save({ description: draft })
        }
      }}
      onKeyDown={(event) => {
        if (isScreenSubmitShortcut(event)) {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
      className="scrollbar-sleek block min-h-32 w-full resize-y rounded-md border border-border/60 bg-transparent px-2 py-1.5 text-sm text-foreground outline-none focus-visible:border-border focus-visible:ring-1 focus-visible:ring-ring"
    />
  )
}

function Property({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <label className="grid grid-cols-[6rem_1fr] items-center gap-2 text-xs text-muted-foreground">
      <span>{label}</span>
      <div className="min-w-0">{children}</div>
    </label>
  )
}

export function PluginTaskDrawer({
  task,
  snapshot,
  sourceTitle,
  saving,
  error,
  onClose,
  onUpdate,
  onStartWorkspace,
  onOpenWorkspace
}: {
  task: PluginTask | null
  snapshot: PluginTaskSourceSnapshot | null
  sourceTitle: string
  saving: boolean
  error: string | null
  onClose: () => void
  onUpdate: (task: PluginTask, update: PluginTaskUpdate) => Promise<boolean>
  onStartWorkspace: (task: PluginTask) => void
  onOpenWorkspace: (task: PluginTask) => void
}): React.JSX.Element {
  const t = useTranslate()
  const save: Save = (update) => (task ? onUpdate(task, update) : Promise.resolve(false))
  return (
    <Sheet open={task !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <VisuallyHidden.Root asChild>
          <SheetTitle>{task?.title ?? sourceTitle}</SheetTitle>
        </VisuallyHidden.Root>
        <VisuallyHidden.Root asChild>
          <SheetDescription>
            {t('auto.components.PluginTaskSource.drawerDescription', 'Preview and edit the task.')}
          </SheetDescription>
        </VisuallyHidden.Root>
        {task && snapshot ? (
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex flex-none items-start gap-2 border-b border-border/60 px-4 py-3">
              <div className="min-w-0 flex-1">
                <span className="text-[12px] text-muted-foreground">{sourceTitle}</span>
                <div className="mt-1">
                  <TitleField key={`${task.id}:${task.title}`} task={task} save={save} />
                </div>
              </div>
              <div className="flex flex-none items-center gap-1">
                {saving ? (
                  <LoaderCircle className="size-4 animate-spin text-muted-foreground" />
                ) : null}
                {task.workspace ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={t(
                      'auto.components.PluginTaskSource.openWorkspace',
                      'Open workspace'
                    )}
                    onClick={() => onOpenWorkspace(task)}
                  >
                    <FolderOpen className="size-4" />
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={t('auto.components.TaskPage.9497f2787c', 'Start workspace')}
                    onClick={() => onStartWorkspace(task)}
                  >
                    <ArrowRight className="size-4" />
                  </Button>
                )}
                {task.url ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={t(
                      'auto.components.PluginTaskSource.openInBrowser',
                      'Open in browser'
                    )}
                    onClick={(event) => task.url && openAppHttpLink(task.url, { event })}
                  >
                    <ExternalLink className="size-4" />
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label={t('auto.components.PluginTaskSource.closeDrawer', 'Close')}
                  onClick={onClose}
                >
                  <X className="size-4" />
                </Button>
              </div>
            </div>
            {error ? (
              <div className="flex flex-none items-center gap-2 border-b border-border/50 px-4 py-2 text-xs text-destructive">
                <AlertCircle className="size-3.5 flex-none" />
                <span className="min-w-0 flex-1">{error}</span>
              </div>
            ) : null}
            <div className="flex-none space-y-2 border-b border-border/40 px-4 py-3">
              {task.statusLabel ? (
                <Property label={t('auto.components.PluginTaskSource.status', 'Status')}>
                  <span className="text-foreground">{task.statusLabel}</span>
                </Property>
              ) : null}
              <Property label={t('auto.components.PluginTaskSource.dueDate', 'Due date')}>
                <DueField key={task.id} task={task} save={save} />
              </Property>
              {canEdit(task, 'group') || task.groupId ? (
                <Property label={t('auto.components.PluginTaskSource.group', 'Group')}>
                  <GroupField
                    key={`${task.id}:${task.groupId ?? ''}`}
                    task={task}
                    snapshot={snapshot}
                    save={save}
                  />
                </Property>
              ) : null}
              <Property label={t('auto.components.PluginTaskSource.urgent', 'Urgent')}>
                <Checkbox
                  checked={task.urgent === true}
                  disabled={!canEdit(task, 'urgent')}
                  aria-label={t('auto.components.PluginTaskSource.urgent', 'Urgent')}
                  onCheckedChange={(checked) => void save({ urgent: checked === true })}
                />
              </Property>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto scrollbar-sleek px-4 py-4">
              <DescriptionField
                key={`${task.id}:${task.description ?? ''}`}
                task={task}
                sourceTitle={sourceTitle}
                save={save}
              />
            </div>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
