import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const PLUGIN_TASK_GROUP_LIMIT = 64
export const PLUGIN_TASKS_PER_GROUP_LIMIT = 500
export const PLUGIN_TASK_SUBTASK_LIMIT = 256
export const PLUGIN_TASK_GROUP_CHOICE_LIMIT = 256

/** Fields a task's edit drawer may change; each is sent in an `update` request. */
export const PLUGIN_TASK_EDITABLE_FIELDS = [
  'title',
  'description',
  'dueDate',
  'urgent',
  'group'
] as const
export type PluginTaskEditableField = (typeof PLUGIN_TASK_EDITABLE_FIELDS)[number]

const pluginTaskSubtaskSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1).max(512),
    title: z.string().min(1).max(4096),
    completed: z.boolean()
  })
)

/** An existing Orca workspace the task is linked to; `id` as `workspace.list` gives it. */
const pluginTaskWorkspaceLinkSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1).max(1024),
    name: z.string().max(256).optional()
  })
)

export const pluginTaskSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1).max(512),
    title: z.string().min(1).max(4096),
    description: z
      .string()
      .max(64 * 1024)
      .nullish(),
    status: z.enum(['open', 'completed']),
    /** Free text shown as given, e.g. an ISO date or "tomorrow". */
    dueDate: z.string().max(64).nullish(),
    /** What the due field starts from when editing, e.g. "2026-12-09"; empty when there is none. */
    dueValue: z.string().max(64).optional(),
    /** The `groupChoices` id the task is under now; null for none. */
    groupId: z.string().min(1).max(256).nullish(),
    /** Set when `description` was shortened; the drawer then leaves it to the plugin's own app. */
    descriptionTruncated: z.boolean().optional(),
    editable: z
      .array(z.enum(PLUGIN_TASK_EDITABLE_FIELDS))
      .max(PLUGIN_TASK_EDITABLE_FIELDS.length)
      .default([]),
    urgent: z.boolean().optional(),
    /** Short state shown beside the title, e.g. "In review". */
    statusLabel: z.string().max(64).optional(),
    tags: z.array(z.string().min(1).max(256)).max(64).default([]),
    subtasks: z.array(pluginTaskSubtaskSchema).max(PLUGIN_TASK_SUBTASK_LIMIT).default([]),
    url: z.string().max(4096).optional(),
    workspace: pluginTaskWorkspaceLinkSchema.optional(),
    /** Hides the complete toggle and editing, e.g. for tasks only their owner may change. */
    readOnly: z.boolean().optional()
  })
)

export const pluginTaskGroupSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1).max(256),
    title: z.string().min(1).max(256),
    tasks: z.array(pluginTaskSchema).max(PLUGIN_TASKS_PER_GROUP_LIMIT)
  })
)

export const pluginTaskSourceSnapshotSchema = lazyZodSchema(() =>
  z.object({
    /** False shows `setup` instead of tasks. */
    configured: z.boolean().default(true),
    setup: z
      .object({
        message: z.string().min(1).max(512),
        /** One of this plugin's commands, run from the setup button (e.g. open its panel). */
        command: z.string().min(1).max(256).optional(),
        actionLabel: z.string().min(1).max(64).optional()
      })
      .optional(),
    accountLabel: z.string().max(256).optional(),
    /** Shown once above the list, e.g. what the last change could not do. */
    notice: z.string().min(1).max(512).optional(),
    /** Shows the add-task form; `create` requests then reach the worker. */
    canCreate: z.boolean().default(false),
    groups: z.array(pluginTaskGroupSchema).max(PLUGIN_TASK_GROUP_LIMIT).default([]),
    /** Where a task can go, sent as `groupId` by `create` and by an `update` of `group`. */
    groupChoices: z
      .array(z.object({ id: z.string().min(1).max(256), title: z.string().min(1).max(256) }))
      .max(PLUGIN_TASK_GROUP_CHOICE_LIMIT)
      .default([]),
    /** Names the choice that takes a task out of every group (`groupId: null`); omit to offer none. */
    noGroupLabel: z.string().min(1).max(64).optional()
  })
)

export type PluginTask = z.infer<typeof pluginTaskSchema>
export type PluginTaskGroup = z.infer<typeof pluginTaskGroupSchema>
export type PluginTaskSourceSnapshot = z.infer<typeof pluginTaskSourceSnapshotSchema>

/** What the source's command receives as its argument; every request answers with a snapshot. */
export type PluginTaskSourceRequest = { source: string } & (
  | { type: 'load' }
  | { type: 'create'; title: string; groupId?: string; dueString?: string; urgent?: boolean }
  | { type: 'setCompleted'; taskId: string; completed: boolean }
  | { type: 'setSubtaskCompleted'; taskId: string; subtaskId: string; completed: boolean }
  | ({ type: 'update'; taskId: string } & PluginTaskUpdate)
)

/** The fields an `update` changes; only those present change, and `dueString: ''` clears the date. */
export type PluginTaskUpdate = {
  title?: string
  description?: string
  dueString?: string
  urgent?: boolean
  groupId?: string | null
}
