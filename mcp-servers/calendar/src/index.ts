#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { google, calendar_v3 } from 'googleapis';
import { getAuthClient } from './auth.js';

// Helper type for MCP tool arguments
type Args<T> = T & Record<string, unknown>;

// Calendar IDs from environment or defaults
const LIFE_CALENDAR_ID = process.env.LIFE_CALENDAR_ID || 'primary';
const READ_CALENDAR_IDS = process.env.READ_CALENDAR_IDS?.split(',') || [LIFE_CALENDAR_ID];

let calendarClient: calendar_v3.Calendar | null = null;

async function getCalendar(): Promise<calendar_v3.Calendar> {
  if (!calendarClient) {
    const auth = await getAuthClient();
    calendarClient = google.calendar({ version: 'v3', auth });
  }
  return calendarClient;
}

// Create MCP server
const server = new Server(
  {
    name: 'calendar-mcp',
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
    name: 'list_calendars',
    description: 'List all calendars accessible to the user. Use this to find calendar IDs.',
    inputSchema: {
      type: 'object' as const,
      properties: {},
    },
  },
  {
    name: 'get_events',
    description: `Get calendar events within a date range. Returns events from all connected calendars (Life + Plena Health). Use this to see what's scheduled, check availability, or understand the day's commitments.`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        start_date: {
          type: 'string',
          description: 'Start date in YYYY-MM-DD format (defaults to today)',
        },
        end_date: {
          type: 'string',
          description: 'End date in YYYY-MM-DD format (defaults to start_date + 1 day)',
        },
        calendar_id: {
          type: 'string',
          description: 'Specific calendar ID to query (optional, defaults to all calendars)',
        },
        max_results: {
          type: 'number',
          description: 'Maximum number of events to return (default 50)',
        },
      },
    },
  },
  {
    name: 'get_today',
    description: `Get all events for today. Quick way to see the day's schedule.`,
    inputSchema: {
      type: 'object' as const,
      properties: {},
    },
  },
  {
    name: 'get_week',
    description: `Get all events for the current week (Monday to Sunday). Good for weekly planning.`,
    inputSchema: {
      type: 'object' as const,
      properties: {},
    },
  },
  {
    name: 'get_free_slots',
    description: `Find free time slots on a given day. Returns available blocks of time between events. Useful for scheduling tasks or finding focus time.`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        date: {
          type: 'string',
          description: 'Date to check in YYYY-MM-DD format (defaults to today)',
        },
        min_duration_minutes: {
          type: 'number',
          description: 'Minimum slot duration in minutes (default 30)',
        },
        work_start: {
          type: 'string',
          description: 'Work day start time in HH:MM format (default 09:00)',
        },
        work_end: {
          type: 'string',
          description: 'Work day end time in HH:MM format (default 18:00)',
        },
      },
    },
  },
  {
    name: 'check_availability',
    description: `Check if a specific time slot is available. Returns true/false and any conflicting events.`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        start_time: {
          type: 'string',
          description: 'Start datetime in ISO format (e.g., 2025-01-20T14:00:00)',
        },
        end_time: {
          type: 'string',
          description: 'End datetime in ISO format (e.g., 2025-01-20T15:00:00)',
        },
      },
      required: ['start_time', 'end_time'],
    },
  },
  {
    name: 'create_event',
    description: `Create a new event on the Life calendar. Use this to schedule meetings, appointments, or block time for tasks. Only works on the Life calendar (not Plena Health which is read-only).`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        title: {
          type: 'string',
          description: 'Event title/summary',
        },
        start_time: {
          type: 'string',
          description: 'Start datetime in ISO format (e.g., 2025-01-20T14:00:00)',
        },
        end_time: {
          type: 'string',
          description: 'End datetime in ISO format (e.g., 2025-01-20T15:00:00)',
        },
        description: {
          type: 'string',
          description: 'Event description/notes (optional)',
        },
        location: {
          type: 'string',
          description: 'Event location (optional)',
        },
      },
      required: ['title', 'start_time', 'end_time'],
    },
  },
  {
    name: 'update_event',
    description: `Update an existing event on the Life calendar. Can change title, time, description, or location.`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        event_id: {
          type: 'string',
          description: 'The event ID to update (from get_events or create_event)',
        },
        title: {
          type: 'string',
          description: 'New event title (optional)',
        },
        start_time: {
          type: 'string',
          description: 'New start datetime in ISO format (optional)',
        },
        end_time: {
          type: 'string',
          description: 'New end datetime in ISO format (optional)',
        },
        description: {
          type: 'string',
          description: 'New description (optional)',
        },
        location: {
          type: 'string',
          description: 'New location (optional)',
        },
      },
      required: ['event_id'],
    },
  },
  {
    name: 'delete_event',
    description: `Delete an event from the Life calendar. Use with caution.`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        event_id: {
          type: 'string',
          description: 'The event ID to delete',
        },
      },
      required: ['event_id'],
    },
  },
  {
    name: 'block_time',
    description: `Block time for focused work on a task. Creates an event on the Life calendar with "[Focus]" prefix. This is the preferred way to schedule time for tasks. Optionally links to a task by including task_id in the description.`,
    inputSchema: {
      type: 'object' as const,
      properties: {
        task_description: {
          type: 'string',
          description: 'What you\'ll be working on (becomes the event title)',
        },
        start_time: {
          type: 'string',
          description: 'Start datetime in ISO format (e.g., 2025-01-20T14:00:00)',
        },
        duration_minutes: {
          type: 'number',
          description: 'How long to block in minutes (default 60)',
        },
        task_id: {
          type: 'string',
          description: 'Optional task ID to link this time block to a specific task',
        },
        context: {
          type: 'string',
          description: 'Life context: work, startup, family, personal, health (optional)',
        },
      },
      required: ['task_description', 'start_time'],
    },
  },
];

// Helper functions
function formatEvent(event: calendar_v3.Schema$Event, calendarName?: string): object {
  const start = event.start?.dateTime || event.start?.date;
  const end = event.end?.dateTime || event.end?.date;

  return {
    id: event.id,
    title: event.summary || '(No title)',
    start,
    end,
    all_day: !event.start?.dateTime,
    location: event.location,
    description: event.description?.substring(0, 200),
    calendar: calendarName,
    status: event.status,
  };
}

function getDateRange(startDate?: string, endDate?: string): { timeMin: string; timeMax: string } {
  const now = new Date();
  const start = startDate ? new Date(startDate) : now;
  start.setHours(0, 0, 0, 0);

  const end = endDate ? new Date(endDate) : new Date(start);
  if (!endDate) {
    end.setDate(end.getDate() + 1);
  }
  end.setHours(23, 59, 59, 999);

  return {
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
  };
}

function getWeekRange(): { timeMin: string; timeMax: string } {
  const now = new Date();
  const dayOfWeek = now.getDay();
  const monday = new Date(now);
  monday.setDate(now.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1));
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  return {
    timeMin: monday.toISOString(),
    timeMax: sunday.toISOString(),
  };
}

// Handle list tools request
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return { tools };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    const calendar = await getCalendar();

    switch (name) {
      case 'list_calendars': {
        const response = await calendar.calendarList.list();
        const calendars = response.data.items?.map((cal) => ({
          id: cal.id,
          name: cal.summary,
          primary: cal.primary,
          access_role: cal.accessRole,
          background_color: cal.backgroundColor,
        }));

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(calendars, null, 2),
            },
          ],
        };
      }

      case 'get_events': {
        const { start_date, end_date, calendar_id, max_results = 50 } = args as Args<{
          start_date?: string;
          end_date?: string;
          calendar_id?: string;
          max_results?: number;
        }>;

        const { timeMin, timeMax } = getDateRange(start_date, end_date);
        const calendarIds = calendar_id ? [calendar_id] : READ_CALENDAR_IDS;

        const allEvents: object[] = [];

        for (const calId of calendarIds) {
          try {
            // Get calendar name
            const calInfo = await calendar.calendarList.get({ calendarId: calId });
            const calName = calInfo.data.summary || calId;

            const response = await calendar.events.list({
              calendarId: calId,
              timeMin,
              timeMax,
              maxResults: max_results,
              singleEvents: true,
              orderBy: 'startTime',
            });

            const events = response.data.items?.map((e) => formatEvent(e, calName)) || [];
            allEvents.push(...events);
          } catch (error) {
            console.error(`Failed to fetch events from calendar ${calId}:`, error);
          }
        }

        // Sort all events by start time
        allEvents.sort((a: any, b: any) => {
          const aStart = new Date(a.start).getTime();
          const bStart = new Date(b.start).getTime();
          return aStart - bStart;
        });

        return {
          content: [
            {
              type: 'text',
              text: allEvents.length > 0
                ? JSON.stringify(allEvents, null, 2)
                : 'No events found in this date range.',
            },
          ],
        };
      }

      case 'get_today': {
        const today = new Date().toISOString().split('T')[0];
        const { timeMin, timeMax } = getDateRange(today, today);

        const allEvents: object[] = [];

        for (const calId of READ_CALENDAR_IDS) {
          try {
            const calInfo = await calendar.calendarList.get({ calendarId: calId });
            const calName = calInfo.data.summary || calId;

            const response = await calendar.events.list({
              calendarId: calId,
              timeMin,
              timeMax,
              singleEvents: true,
              orderBy: 'startTime',
            });

            const events = response.data.items?.map((e) => formatEvent(e, calName)) || [];
            allEvents.push(...events);
          } catch (error) {
            console.error(`Failed to fetch events from calendar ${calId}:`, error);
          }
        }

        allEvents.sort((a: any, b: any) => {
          const aStart = new Date(a.start).getTime();
          const bStart = new Date(b.start).getTime();
          return aStart - bStart;
        });

        return {
          content: [
            {
              type: 'text',
              text: allEvents.length > 0
                ? `Today's schedule (${today}):\n\n${JSON.stringify(allEvents, null, 2)}`
                : `No events scheduled for today (${today}).`,
            },
          ],
        };
      }

      case 'get_week': {
        const { timeMin, timeMax } = getWeekRange();

        const allEvents: object[] = [];

        for (const calId of READ_CALENDAR_IDS) {
          try {
            const calInfo = await calendar.calendarList.get({ calendarId: calId });
            const calName = calInfo.data.summary || calId;

            const response = await calendar.events.list({
              calendarId: calId,
              timeMin,
              timeMax,
              singleEvents: true,
              orderBy: 'startTime',
            });

            const events = response.data.items?.map((e) => formatEvent(e, calName)) || [];
            allEvents.push(...events);
          } catch (error) {
            console.error(`Failed to fetch events from calendar ${calId}:`, error);
          }
        }

        allEvents.sort((a: any, b: any) => {
          const aStart = new Date(a.start).getTime();
          const bStart = new Date(b.start).getTime();
          return aStart - bStart;
        });

        return {
          content: [
            {
              type: 'text',
              text: allEvents.length > 0
                ? `This week's schedule:\n\n${JSON.stringify(allEvents, null, 2)}`
                : 'No events scheduled for this week.',
            },
          ],
        };
      }

      case 'get_free_slots': {
        const {
          date,
          min_duration_minutes = 30,
          work_start = '09:00',
          work_end = '18:00',
        } = args as Args<{
          date?: string;
          min_duration_minutes?: number;
          work_start?: string;
          work_end?: string;
        }>;

        const targetDate = date || new Date().toISOString().split('T')[0];
        const { timeMin, timeMax } = getDateRange(targetDate, targetDate);

        // Collect all events from all calendars
        const allEvents: { start: Date; end: Date }[] = [];

        for (const calId of READ_CALENDAR_IDS) {
          try {
            const response = await calendar.events.list({
              calendarId: calId,
              timeMin,
              timeMax,
              singleEvents: true,
              orderBy: 'startTime',
            });

            response.data.items?.forEach((event) => {
              if (event.start?.dateTime && event.end?.dateTime) {
                allEvents.push({
                  start: new Date(event.start.dateTime),
                  end: new Date(event.end.dateTime),
                });
              } else if (event.start?.date) {
                // All-day event - blocks the whole day
                const dayStart = new Date(targetDate + 'T' + work_start + ':00');
                const dayEnd = new Date(targetDate + 'T' + work_end + ':00');
                allEvents.push({ start: dayStart, end: dayEnd });
              }
            });
          } catch (error) {
            console.error(`Failed to fetch events from calendar ${calId}:`, error);
          }
        }

        // Sort events by start time
        allEvents.sort((a, b) => a.start.getTime() - b.start.getTime());

        // Find free slots
        const workStart = new Date(targetDate + 'T' + work_start + ':00');
        const workEnd = new Date(targetDate + 'T' + work_end + ':00');

        const freeSlots: { start: string; end: string; duration_minutes: number }[] = [];
        let currentTime = workStart;

        for (const event of allEvents) {
          if (event.start > currentTime) {
            const slotDuration = (event.start.getTime() - currentTime.getTime()) / 60000;
            if (slotDuration >= min_duration_minutes) {
              freeSlots.push({
                start: currentTime.toISOString(),
                end: event.start.toISOString(),
                duration_minutes: Math.round(slotDuration),
              });
            }
          }
          if (event.end > currentTime) {
            currentTime = event.end;
          }
        }

        // Check for free time after last event
        if (currentTime < workEnd) {
          const slotDuration = (workEnd.getTime() - currentTime.getTime()) / 60000;
          if (slotDuration >= min_duration_minutes) {
            freeSlots.push({
              start: currentTime.toISOString(),
              end: workEnd.toISOString(),
              duration_minutes: Math.round(slotDuration),
            });
          }
        }

        return {
          content: [
            {
              type: 'text',
              text: freeSlots.length > 0
                ? `Free slots on ${targetDate} (minimum ${min_duration_minutes} minutes):\n\n${JSON.stringify(freeSlots, null, 2)}`
                : `No free slots of ${min_duration_minutes}+ minutes found on ${targetDate}.`,
            },
          ],
        };
      }

      case 'check_availability': {
        const { start_time, end_time } = args as Args<{
          start_time: string;
          end_time: string;
        }>;

        const checkStart = new Date(start_time);
        const checkEnd = new Date(end_time);

        const conflicts: object[] = [];

        for (const calId of READ_CALENDAR_IDS) {
          try {
            const calInfo = await calendar.calendarList.get({ calendarId: calId });
            const calName = calInfo.data.summary || calId;

            const response = await calendar.events.list({
              calendarId: calId,
              timeMin: checkStart.toISOString(),
              timeMax: checkEnd.toISOString(),
              singleEvents: true,
            });

            response.data.items?.forEach((event) => {
              conflicts.push(formatEvent(event, calName));
            });
          } catch (error) {
            console.error(`Failed to check calendar ${calId}:`, error);
          }
        }

        const isAvailable = conflicts.length === 0;

        return {
          content: [
            {
              type: 'text',
              text: isAvailable
                ? `Available: Yes. The time slot from ${start_time} to ${end_time} is free.`
                : `Available: No. Conflicts found:\n\n${JSON.stringify(conflicts, null, 2)}`,
            },
          ],
        };
      }

      case 'create_event': {
        const { title, start_time, end_time, description, location } = args as Args<{
          title: string;
          start_time: string;
          end_time: string;
          description?: string;
          location?: string;
        }>;

        const event = await calendar.events.insert({
          calendarId: LIFE_CALENDAR_ID,
          requestBody: {
            summary: title,
            description,
            location,
            start: {
              dateTime: new Date(start_time).toISOString(),
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            },
            end: {
              dateTime: new Date(end_time).toISOString(),
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            },
          },
        });

        return {
          content: [
            {
              type: 'text',
              text: `Event created successfully:\n${JSON.stringify(formatEvent(event.data, 'Life'), null, 2)}`,
            },
          ],
        };
      }

      case 'update_event': {
        const { event_id, title, start_time, end_time, description, location } = args as Args<{
          event_id: string;
          title?: string;
          start_time?: string;
          end_time?: string;
          description?: string;
          location?: string;
        }>;

        // First get the existing event
        const existing = await calendar.events.get({
          calendarId: LIFE_CALENDAR_ID,
          eventId: event_id,
        });

        // Build the update
        const updates: calendar_v3.Schema$Event = {};
        if (title !== undefined) updates.summary = title;
        if (description !== undefined) updates.description = description;
        if (location !== undefined) updates.location = location;
        if (start_time !== undefined) {
          updates.start = {
            dateTime: new Date(start_time).toISOString(),
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          };
        }
        if (end_time !== undefined) {
          updates.end = {
            dateTime: new Date(end_time).toISOString(),
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          };
        }

        const event = await calendar.events.patch({
          calendarId: LIFE_CALENDAR_ID,
          eventId: event_id,
          requestBody: updates,
        });

        return {
          content: [
            {
              type: 'text',
              text: `Event updated successfully:\n${JSON.stringify(formatEvent(event.data, 'Life'), null, 2)}`,
            },
          ],
        };
      }

      case 'delete_event': {
        const { event_id } = args as Args<{ event_id: string }>;

        // First get the event to confirm it exists and show what's being deleted
        const existing = await calendar.events.get({
          calendarId: LIFE_CALENDAR_ID,
          eventId: event_id,
        });

        const eventInfo = formatEvent(existing.data, 'Life');

        await calendar.events.delete({
          calendarId: LIFE_CALENDAR_ID,
          eventId: event_id,
        });

        return {
          content: [
            {
              type: 'text',
              text: `Event deleted successfully:\n${JSON.stringify(eventInfo, null, 2)}`,
            },
          ],
        };
      }

      case 'block_time': {
        const {
          task_description,
          start_time,
          duration_minutes = 60,
          task_id,
          context,
        } = args as Args<{
          task_description: string;
          start_time: string;
          duration_minutes?: number;
          task_id?: string;
          context?: string;
        }>;

        const startDate = new Date(start_time);
        const endDate = new Date(startDate.getTime() + duration_minutes * 60000);

        // Build description
        let eventDescription = `Focus time blocked by Personal OS`;
        if (task_id) {
          eventDescription += `\n\nTask ID: ${task_id}`;
        }
        if (context) {
          eventDescription += `\nContext: ${context}`;
        }

        // Build title with [Focus] prefix and optional context tag
        let title = `[Focus] ${task_description}`;
        if (context) {
          title = `[Focus] [${context}] ${task_description}`;
        }

        const event = await calendar.events.insert({
          calendarId: LIFE_CALENDAR_ID,
          requestBody: {
            summary: title,
            description: eventDescription,
            start: {
              dateTime: startDate.toISOString(),
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            },
            end: {
              dateTime: endDate.toISOString(),
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            },
            // Set as "busy" so it shows up in free/busy queries
            transparency: 'opaque',
          },
        });

        return {
          content: [
            {
              type: 'text',
              text: `Time blocked successfully (${duration_minutes} minutes):\n${JSON.stringify(formatEvent(event.data, 'Life'), null, 2)}`,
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
  console.error('Calendar MCP server running on stdio');
}

main().catch(console.error);
