# MentorConnect
## Entity Relationship Diagram

```mermaid
erDiagram

    PROFILES {
        uuid id PK
        varchar full_name
        varchar role
        timestamp created_at
    }

    MEETINGS {
        uuid id PK
        uuid host_id FK
        varchar meeting_code UK
        varchar title
        varchar status
        varchar join_mode
        boolean is_locked
        timestamp created_at
        timestamp started_at
        timestamp ended_at
    }

    MEETING_PARTICIPANTS {
        uuid meeting_id PK, FK
        uuid user_id PK, FK
        varchar participant_status
        timestamp requested_at
        timestamp joined_at
        timestamp left_at
    }

    MESSAGES {
        uuid id PK
        uuid meeting_id FK
        uuid sender_id FK
        text content
        timestamp sent_at
    }

    CODE_ROOMS {
        uuid id PK
        uuid meeting_id FK
        varchar language
        text code_content
        timestamp updated_at
    }

    PROFILES ||--o{ MEETINGS : hosts

    MEETINGS ||--o{ MEETING_PARTICIPANTS : has
    PROFILES ||--o{ MEETING_PARTICIPANTS : participates

    MEETINGS ||--o{ MESSAGES : contains
    PROFILES ||--o{ MESSAGES : sends

    MEETINGS ||--o| CODE_ROOMS : 