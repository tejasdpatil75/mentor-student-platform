
# 1-on-1 Mentor-Student Platform
## Entity Relationship Diagram

```mermaid
erDiagram

    USERS {
        uuid id PK
        varchar full_name
        varchar email UK
        varchar role
        timestamp created_at
    }

    STUDENT_PROFILES {
        uuid user_id PK, FK
        varchar education
        text interests
    }

    MENTOR_PROFILES {
        uuid user_id PK, FK
        text bio
        int experience
        decimal hourly_rate
    }

    SKILLS {
        uuid id PK
        varchar skill_name UK
    }yes

    MENTOR_SKILLS {
        uuid id PK
        uuid mentor_id FK
        uuid skill_id FK
    }

    AVAILABILITY_SLOTS {
        uuid id PK
        uuid mentor_id FK
        timestamp start_time
        timestamp end_time
        boolean is_available
    }

    BOOKINGS {
        uuid id PK
        uuid student_id FK
        uuid mentor_id FK
        uuid slot_id FK
        varchar status
        timestamp created_at
    }

    SESSIONS {
        uuid id PK
        uuid booking_id FK
        varchar meeting_url
        timestamp started_at
        timestamp ended_at
    }

    MESSAGES {
        uuid id PK
        uuid session_id FK
        uuid sender_id FK
        text content
        timestamp sent_at
    }

    CODE_ROOMS {
        uuid id PK
        uuid session_id FK
        varchar language
        text code_content
    }

    USERS ||--o| STUDENT_PROFILES : has
    USERS ||--o| MENTOR_PROFILES : has

    MENTOR_PROFILES ||--o{ MENTOR_SKILLS : possesses
    SKILLS ||--o{ MENTOR_SKILLS : maps

    MENTOR_PROFILES ||--o{ AVAILABILITY_SLOTS : provides

    STUDENT_PROFILES ||--o{ BOOKINGS : creates
    MENTOR_PROFILES ||--o{ BOOKINGS : receives
    AVAILABILITY_SLOTS ||--o{ BOOKINGS : selected_for

    BOOKINGS ||--o| SESSIONS : generates

    SESSIONS ||--o{ MESSAGES : contains
    USERS ||--o{ MESSAGES : sends

    SESSIONS ||--o| CODE_ROOMS : contains
```
