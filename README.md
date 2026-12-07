# BrainSpace

**Learn Smarter. Think Deeper.**

BrainSpace is an AI-powered personal learning workspace designed to turn learning materials into understanding, practice, review and actionable learning insights.

> Status: M1 Foundation in progress. The frontend foundation is
> runnable locally, with routing, layouts, API client, authentication
> guards and automated tests. Backend integration and business
> features are not yet complete.

## Why BrainSpace?

Learners often collect scattered resources, struggle with difficult concepts, forget what they have studied and lack feedback on what to review next. BrainSpace connects these activities into one learning cycle: **Set goals → Learn → Practice → Analyze → Review → Improve**.

## Planned features (v1.0)

| Module | Planned capability |
|---|---|
| Authentication & profile | Registration, login/logout, student/instructor/admin roles |
| Learning Path | Editable personal roadmaps, AI-generated suggestions, progress |
| Course Management | Free courses, chapters, lessons, enrollment and moderation |
| AI Tutor | Document-grounded Q&A with retrieval and source references |
| Knowledge Library & Notes | Private PDF/TXT uploads, tags, notes and search |
| Quiz & Flashcards | AI-generated practice, scoring and basic spaced review |
| Learning Analytics | Progress, topic accuracy, due cards and review suggestions |

Knowledge graphs, community, advanced gamification, payments and external reminders are outside the committed v1.0 scope.

## Proposed technology stack

React + TypeScript + Vite, React Router, Tailwind CSS; Node.js + Express + TypeScript; PostgreSQL + Prisma; pgvector and one LLM/embedding provider; private object storage. Architecture: modular monolith with REST APIs. Public deployment is a release goal.

## Repository structure

```text
brainspace/
├── .github/                 # Issue and pull request templates
├── frontend/                # React application foundation
├── backend/                 # Backend foundation planned
├── docs/                    # Project and technical documentation
├── .node-version            # Shared Node.js runtime version
├── README.md
├── CONTRIBUTING.md
├── FUNCTIONAL_SPECIFICATION.md
└── IMPLEMENTATION_GUIDE.md
```

## Getting started

### Clone the repository

```bash
git clone https://github.com/anyl-mely/brainspace.git
cd brainspace
```

Existing collaborators should update their remote URL rather than clone again if their local copy is already correct.

### Frontend development

Required runtime: Node.js 24.23.0 and npm 11.21.3.

The Node.js version is recorded in `.node-version`
at the repository root.

```bash
cd frontend
npm ci
cp -n .env.example .env
npm run dev
```

Open http://localhost:5173.

Run the frontend quality gate:

```bash
npm run check
```

See the [Frontend README](frontend/README.md)
for architecture, configuration and testing instructions.

### Backend development

Backend scaffolding, database configuration, migrations,
seed data and API integration are still in progress.

The frontend health check is prepared for
GET /api/v1/health, but real integration remains pending.

See the [Implementation Guide](IMPLEMENTATION_GUIDE.md)
for the planned backend setup.

## Documentation

**[Documentation index](docs/README.md)** — Browse documents by purpose.

Development documentation and Issue/PR templates are maintained in Vietnamese for the team. Technical identifiers, commands and filenames retain their original form.

- [Functional specification](FUNCTIONAL_SPECIFICATION.md)
- [Implementation guide](IMPLEMENTATION_GUIDE.md)
- [Contribution guidelines](CONTRIBUTING.md)
- [Git workflow](docs/development/GIT_WORKFLOW.md)
- [Coding conventions](docs/development/CODING_CONVENTIONS.md)
- [Project roadmap](docs/project-management/PROJECT_ROADMAP.md)
- [Database design](docs/design/DATABASE_DESIGN.md)
- [API specification](docs/design/API_SPECIFICATION.md)
- [Testing guide](docs/development/TESTING_GUIDE.md)
- [Kickoff checklist](docs/project-management/KICKOFF_CHECKLIST.md)
- [Milestone dependency analysis](docs/project-management/DEPENDENCY_ANALYSIS.md)
- [UI design and wireframes](docs/design/UI_DESIGN.md)
- [Frontend development guide](frontend/README.md)

## Team

A team of three developers: [anyl-mely](https://github.com/anyl-mely) (Leader / Platform), [khongloan9811-arch](https://github.com/khongloan9811-arch) (AI & Knowledge), and [Quanndhe186402](https://github.com/Quanndhe186402) (Learning Intelligence). See the [Project Roadmap](docs/project-management/PROJECT_ROADMAP.md) for issue ownership and [Kickoff Issue #2](https://github.com/anyl-mely/brainspace/issues/2) for recorded team decisions. Individual contributions are tracked through issues, commits and independently reviewed pull requests.

## Development workflow

GitHub Flow: short-lived task branches from `main`, Conventional Commits, pull requests, at least one independent approval and merge commits. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Live demo

Not deployed yet. A public URL and safe demo accounts will be added after deployment and verification.

## License

No open-source license has been selected. The repository's public visibility does not itself grant a license to reuse the code. The team will decide licensing before release.
