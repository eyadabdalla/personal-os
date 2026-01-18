#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import {
  listTasks,
  createTask,
  updateTask,
  completeTask,
  dropTask,
  rescheduleTask,
  getTask,
  getTaskStats,
  type Task,
  type CreateTaskInput,
  type UpdateTaskInput,
  type ListTasksInput,
} from './db.js';

// Helper type for MCP tool arguments (SDK validates against inputSchema before calling)
type Args<T> = T & Record<string, unknown>;

// Create MCP server
const server = new Server(
  {
    name: 'tasks-mcp',
    version: '0.1.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Define tools
const tools: Tool[] = [
  {
    name: 'list_tasks',
    description: `List tasks from the personal task database. By default, shows only active tasks (not completed or dropped). Use this to see what's on the plate, find tasks by context, or check upcoming deadlines.`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        status: {
          oneOf: [
            { type: 'string', enum: ['captured', 'scheduled', 'in_progress', 'done', 'dropped'] },
            {
              type: 'array',
              items: { type: 'string', enum: ['captured', 'scheduled', 'in_progress', 'done', 'dropped'] },
            },
          ],
          description: 'Filter by status (single or array)',
        },
        context: {
          oneOf: [
            { type: 'string', enum: ['work', 'startup', 'family', 'personal', 'health'] },
            {
              type: 'array',
              items: { type: 'string', enum: ['work', 'startup', 'family', 'personal', 'health'] },
            },
          ],
          description: 'Filter by life area (single or array)',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of tasks to return',
        },
        include_completed: {
          type: 'boolean',
          description: 'Include completed tasks (default: false)',
        },
        include_dropped: {
          type: 'boolean',
          description: 'Include dropped tasks (default: false)',
        },
      },
    },
  },
  {
    name: 'get_task',
    description: 'Get details of a specific task by ID',
    inputSchema: {
      type: 'object' as const,
      properties: {
        id: {
          type: 'number',
          description: 'Task ID',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'create_task',
    description: `Capture a new task. Use this when the user mentions something they need to do. Extract the description, context (work/startup/family/personal/health), deadline if mentioned, and rough time estimate if possible.`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        description: {
          type: 'string',
          description: 'What needs to be done',
        },
        context: {
          type: 'string',
          enum: ['work', 'startup', 'family', 'personal', 'health'],
          description: 'Life area this task belongs to',
        },
        deadline: {
          type: 'string',
          description: 'Due date in YYYY-MM-DD format',
        },
        estimated_minutes: {
          type: 'number',
          description: 'Estimated time to complete in minutes',
        },
        notes: {
          type: 'string',
          description: 'Additional notes or context',
        },
      },
      required: ['description'],
    },
  },
  {
    name: 'update_task',
    description: 'Update an existing task. Use this to modify task details, change status, or add notes.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        id: {
          type: 'number',
          description: 'Task ID to update',
        },
        description: {
          type: 'string',
          description: 'Updated description',
        },
        context: {
          type: 'string',
          enum: ['work', 'startup', 'family', 'personal', 'health'],
          description: 'Updated life area',
        },
        status: {
          type: 'string',
          enum: ['captured', 'scheduled', 'in_progress', 'done', 'dropped'],
          description: 'Updated status',
        },
        deadline: {
          type: 'string',
          description: 'Updated deadline in YYYY-MM-DD format',
        },
        estimated_minutes: {
          type: 'number',
          description: 'Updated time estimate in minutes',
        },
        notes: {
          type: 'string',
          description: 'Updated notes',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'complete_task',
    description: `Mark a task as done. Optionally record how long it actually took (for learning patterns). Celebrate the completion!`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        id: {
          type: 'number',
          description: 'Task ID to complete',
        },
        actual_minutes: {
          type: 'number',
          description: 'How long it actually took (for learning patterns)',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'drop_task',
    description: `Drop a task that's no longer relevant or needed. This is guilt-free! Tasks can be dropped because priorities change, they're no longer relevant, or they've been sitting too long. Always provide a brief reason for future reference.`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        id: {
          type: 'number',
          description: 'Task ID to drop',
        },
        reason: {
          type: 'string',
          description: 'Why this task is being dropped (for future reference)',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'reschedule_task',
    description: `Reschedule a task to a new deadline. This increments the reschedule counter for pattern tracking. No guilt - sometimes things need to move!`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        id: {
          type: 'number',
          description: 'Task ID to reschedule',
        },
        new_deadline: {
          type: 'string',
          description: 'New deadline in YYYY-MM-DD format',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'get_task_stats',
    description: `Get statistics about tasks - total active, breakdown by context and status, overdue count, and upcoming deadlines. Use this to understand current load and help with prioritization.`,
    inputSchema: {
      type: 'object' as const,
      properties: {},
    },
  },
  {
    name: 'get_priority_task',
    description: `Get the single most important task to focus on right now. Considers: overdue tasks first, then due today, then due this week, then by creation date. Returns ONE task for focus.`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        context: {
          type: 'string',
          enum: ['work', 'startup', 'family', 'personal', 'health'],
          description: 'Optionally filter by life area',
        },
      },
    },
  },
];

// Handle list tools request
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return { tools };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'list_tasks': {
        const input = args as ListTasksInput;
        const tasks = listTasks(input);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(tasks, null, 2),
            },
          ],
        };
      }

      case 'get_task': {
        const { id } = args as { id: number };
        const task = getTask(id);
        if (!task) {
          return {
            content: [{ type: 'text', text: `Task with ID ${id} not found` }],
            isError: true,
          };
        }
        return {
          content: [{ type: 'text', text: JSON.stringify(task, null, 2) }],
        };
      }

      case 'create_task': {
        const input = args as Args<CreateTaskInput>;
        const task = createTask(input);
        return {
          content: [
            {
              type: 'text',
              text: `Task created:\n${JSON.stringify(task, null, 2)}`,
            },
          ],
        };
      }

      case 'update_task': {
        const input = args as Args<UpdateTaskInput>;
        const task = updateTask(input);
        if (!task) {
          return {
            content: [{ type: 'text', text: `Task with ID ${input.id} not found` }],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: `Task updated:\n${JSON.stringify(task, null, 2)}`,
            },
          ],
        };
      }

      case 'complete_task': {
        const { id, actual_minutes } = args as { id: number; actual_minutes?: number };
        const task = completeTask(id, actual_minutes);
        if (!task) {
          return {
            content: [{ type: 'text', text: `Task with ID ${id} not found` }],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: `Task completed! 🎉\n${JSON.stringify(task, null, 2)}`,
            },
          ],
        };
      }

      case 'drop_task': {
        const { id, reason } = args as { id: number; reason?: string };
        const task = dropTask(id, reason);
        if (!task) {
          return {
            content: [{ type: 'text', text: `Task with ID ${id} not found` }],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: `Task dropped (no guilt!):\n${JSON.stringify(task, null, 2)}`,
            },
          ],
        };
      }

      case 'reschedule_task': {
        const { id, new_deadline } = args as { id: number; new_deadline?: string };
        const task = rescheduleTask(id, new_deadline);
        if (!task) {
          return {
            content: [{ type: 'text', text: `Task with ID ${id} not found` }],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: `Task rescheduled (rescheduled ${task.times_rescheduled} times):\n${JSON.stringify(task, null, 2)}`,
            },
          ],
        };
      }

      case 'get_task_stats': {
        const stats = getTaskStats();
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(stats, null, 2),
            },
          ],
        };
      }

      case 'get_priority_task': {
        const { context } = args as { context?: Task['context'] };

        // Get overdue tasks first
        let tasks = listTasks({ context, limit: 1 });

        // Filter to find priority: overdue > due today > due this week > oldest
        const today = new Date().toISOString().split('T')[0];
        const weekFromNow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

        const allTasks = listTasks({ context });

        // Priority order
        const overdue = allTasks.filter(t => t.deadline && t.deadline < today);
        const dueToday = allTasks.filter(t => t.deadline === today);
        const dueThisWeek = allTasks.filter(t => t.deadline && t.deadline > today && t.deadline <= weekFromNow);
        const rest = allTasks.filter(t => !t.deadline || t.deadline > weekFromNow);

        const priorityTask = overdue[0] || dueToday[0] || dueThisWeek[0] || rest[0];

        if (!priorityTask) {
          return {
            content: [
              {
                type: 'text',
                text: context
                  ? `No active tasks found for context: ${context}`
                  : 'No active tasks found. Enjoy the moment!',
              },
            ],
          };
        }

        let urgency = 'normal';
        if (priorityTask.deadline) {
          if (priorityTask.deadline < today) urgency = 'OVERDUE';
          else if (priorityTask.deadline === today) urgency = 'due today';
          else if (priorityTask.deadline <= weekFromNow) urgency = 'due this week';
        }

        return {
          content: [
            {
              type: 'text',
              text: `Priority task (${urgency}):\n${JSON.stringify(priorityTask, null, 2)}`,
            },
          ],
        };
      }

      default:
        return {
          content: [{ type: 'text', text: `Unknown tool: ${name}` }],
          isError: true,
        };
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      content: [{ type: 'text', text: `Error: ${errorMessage}` }],
      isError: true,
    };
  }
});

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('Tasks MCP server running on stdio');
}

main().catch(console.error);
