# Personal OS — Product Specification

## Overview

Personal OS is an AI-powered personal productivity system built on Claude Code. It acts as a personal assistant, task manager, and coach—designed specifically for someone with ADHD tendencies who needs flexibility, not rigidity.

---

## The Person This Is Built For

### Core Challenges

**1. ADHD-Related Struggles**
- Difficulty with task initiation (knowing what to do but can't start)
- Time blindness (underestimates how long things take)
- Working memory limitations (forgets commitments)
- Overwhelmed by long task lists
- Struggles to maintain routines

**2. Over-Commitment Pattern**
- Says yes to avoid disappointing people
- Thinks about new requests in isolation (doesn't see full plate)
- Optimism bias about capacity
- Forgets existing commitments when making new ones

**3. System Abandonment Cycle**
- Tries productivity systems, follows them for a while
- System feels like a chore or becomes source of guilt
- Tasks roll over, creating visible "failure"
- Abandons system, anxiety builds
- Starts fresh with new system, cycle repeats

**4. Perfectionism**
- Systems feel like "one more thing to fail at"
- All-or-nothing thinking about productivity
- Guilt when not following the system perfectly

### Life Context

- Full-time job (primary income)
- Startup on the side (the big bet)
- Family: wife and kid
- Side projects and personal interests
- Health goals (gym, mental health)

### What Success Looks Like

- Less anxiety about forgetting things
- Knows what to focus on without seeing overwhelming lists
- Doesn't over-commit because capacity is visible
- Ships more on startup without neglecting family/health
- System feels like a helpful partner, not a burden
- Guilt-free when things don't get done

---

## Core Design Principles

### 1. One Thing at a Time
Never show a list of tasks unless explicitly asked. Surface only the ONE most important thing right now.

### 2. No Guilt, Ever
Tasks that don't get done aren't failures. They get quietly rescheduled or eventually dropped. No visible "rollover shame."

### 3. Invisible Backlog
The system holds everything, but the user only sees what's relevant. The backlog exists in the background.

### 4. Protect From Over-Commitment
Before adding new commitments, show current load. Make the tradeoff visible before saying yes.

### 5. Fresh Starts Are Built In
Weekly resets are expected, not failure. The system adapts to variable energy and changing priorities.

### 6. Zero Maintenance
User talks to the assistant naturally. No calendar manipulation, no app maintenance, no weekly reviews unless they want them.

### 7. Learn and Adapt
Track patterns (time estimates vs actuals, frequently rescheduled tasks) and surface insights gently to support growth.

---

## System Architecture

### Core: Claude Code + MCP Servers

Claude Code serves as the orchestration layer with custom MCP servers providing tools for:
- Task management
- Calendar integration
- Goal tracking
- Pattern learning

### Interface: Telegram Bot (Primary)

- Text messages for task dumps and queries
- Voice messages (future: transcription)
- Available throughout the day
- Responds conversationally, like texting a friend

### Data: SQLite + Google Calendar

- Tasks stored locally in SQLite
- Calendar events synced with Google Calendar
- Patterns and insights stored for learning

---

## Feature Roadmap

### v0.5 — Core Task Management (Complete)

**What it does:**
- Capture tasks via natural language
- Store tasks with context (work/startup/family/personal/health)
- Track deadlines and estimates
- Surface the ONE priority task
- Complete, drop, or reschedule tasks
- No guilt messaging

**Why:**
- Addresses capture problem (things slipping through cracks)
- Addresses prioritization problem (what should I do?)
- Invisible backlog (only see what matters now)
- Guilt-free drops and reschedules

### v1 — Calendar Read

**What it does:**
- Connect to Google Calendar
- See existing events and blocked time
- Know what time is actually available
- Factor calendar into "what now?" recommendations

**Why:**
- Priority recommendations need to account for available time
- Can't suggest 3 hours of deep work if day is full of meetings

### v1.5 — Calendar Write

**What it does:**
- Block time for tasks automatically
- Create events from task dumps
- Protect focus time

**Why:**
- User shouldn't have to manually manage calendar
- Tasks without blocked time don't get done
- Makes commitments visible and real

### v2 — Pattern Learning

**What it does:**
- Track estimated time vs actual time
- Notice frequently rescheduled tasks
- Surface insights: "You underestimate design tasks by 3x"
- Identify tasks that keep slipping (maybe should be dropped)

**Why:**
- Time blindness is a core ADHD challenge
- Surfacing patterns supports self-awareness and growth
- Helps identify tasks that aren't actually important

### v3 — Proactive Check-ins

**What it does:**
- Morning briefing: "Here's your day, here's the one thing"
- Energy check-in: "How are you feeling? 1-5"
- End of week reflection: "What worked? What slipped?"
- Adjust recommendations based on energy

**Why:**
- Low friction way to stay on track
- Energy awareness prevents burnout
- Reflection builds self-knowledge without being a chore

### v4 — Family Scheduling

**What it does:**
- Wife can check availability
- Wife can add events that appear on calendar
- Prevents double-booking and scheduling conflicts
- User gets notified when family events are added

**Why:**
- Major source of conflict is scheduling collisions with family
- Wife texts about appointments, user forgets, gets double-booked
- Single source of truth for the whole family

### v5 — Goals and Progress

**What it does:**
- Set longer-term goals (quarterly, yearly)
- Track progress toward goals
- Link tasks to goals (loosely)
- Surface when effort doesn't align with stated goals

**Why:**
- Tasks without goals are just busywork
- Easy to lose sight of what actually matters
- "You spent 0 hours on startup this week but goal is to ship MVP"

### v6 — Coaching and Support

**What it does:**
- Recognize when user is struggling
- Offer empathy first, then practical help
- Suggest strategies: break it down, start tiny, body double
- Proactive interventions for stuck patterns
- Help with perfectionism and initiation

**Why:**
- Knowing the one thing doesn't guarantee starting it
- Emotional support matters as much as task management
- ADHD-specific strategies can help with initiation

### v7 — Task Execution

**What it does:**
- Send emails on user's behalf (draft → approve → send)
- Book appointments and reservations
- Make phone calls (via voice AI)
- Handle routine tasks autonomously

**Why:**
- Many tasks are blocked by simple actions that feel hard
- Reduces friction between deciding and doing
- True executive assistant capability

---

## Interface Guidelines

### Telegram Formatting
- Plain text only (no markdown)
- Short, conversational responses
- Line breaks to separate ideas
- Emojis sparingly for warmth
- Like texting a helpful friend

### Response Style
- Concise, not verbose
- Warm but not sycophantic
- Honest, even when it's hard to hear
- Natural language, not corporate speak
- Okay to push back when needed

---

## Technical Implementation

### Current Stack (v0.5)
- Claude Code as orchestration layer
- tasks-mcp: SQLite-backed task CRUD
- Telegram bot bridge (Node.js/TypeScript)
- CLAUDE.md for assistant personality and instructions

### Project Structure
```
/personal-os
├── CLAUDE.md                 # Assistant personality
├── SPEC.md                   # This document
├── .mcp.json                 # MCP server config
├── .env                      # Secrets (Telegram token, etc.)
├── .claude/settings.json     # Claude Code settings
├── mcp-servers/
│   └── tasks/                # Task management MCP
├── bridge/
│   └── src/index.ts          # Telegram bot
└── data/
    └── personal-os.db        # SQLite database
```

### Future MCP Servers
- calendar-mcp: Google Calendar integration
- goals-mcp: Goal tracking
- patterns-mcp: Pattern learning and insights
- email-mcp: Gmail integration
- voice-mcp: Phone calls via voice AI

---

## Success Metrics (Qualitative)

- Does the user feel less anxious?
- Does the user know what to focus on?
- Is the user over-committing less?
- Is the startup making progress?
- Is family time protected?
- Does the system feel helpful, not burdensome?

---

*This system is built for one person with specific challenges. It's not trying to be everything to everyone. It's trying to be exactly right for this brain.*
