"""SQLite layer. Pure functions over a connection.

One module per kind of record; every name is also importable from here.
"""

import time  # noqa: F401 - tests set the clock through db.time

from .schema import (  # noqa: F401
    SCHEMA,
    _check_columns,
)
from .connection import (  # noqa: F401
    Connections,
    _ThreadConnection,
    _UNSET,
    _open,
    _write_depth,
    _write_lock,
    _writes,
    connect,
)
from .recipients import (  # noqa: F401
    _drop_recipient,
    adopt_agent_id,
    add_stopped,
    delete_recipient,
    displaced,
    get_recipient,
    is_retired,
    list_recipients,
    lookup_user_by_agent_id,
    lookup_user_by_pane,
    lookup_user_by_restored_label,
    name_taken_by_other,
    record_harness_switch,
    set_session,
    record_observed_effort,
    record_observed_model,
    register,
    rename_recipient,
    retire_recipient,
    retired_agents,
    set_cwd,
    set_recipient_effort,
    set_recipient_model,
    was_retired,
)
from .supervisor import (  # noqa: F401
    SUPERVISOR_KEY,
    _supervisor_row,
    clear_supervisor,
    get_supervisor,
    set_supervisor,
    set_supervisor_cursor,
)
from .summaries import (  # noqa: F401
    SUMMARY_HISTORY,
    record_summary,
    latest_summaries,
    set_owner_note,
    summaries_by_user,
)
from .tasks import (  # noqa: F401
    TASK_STATUSES,
    PingRefused,
    TaskNoteRequired,
    _tasks_where,
    _validate_task_deps,
    add_task_comment,
    add_task_ping,
    create_task,
    current_tasks,
    delete_task,
    get_task,
    list_tasks,
    task_comments,
    task_counts,
    task_ids,
    update_task,
)
from .teams import (  # noqa: F401
    TeamNameConflict,
    _init_board_read,
    _team_name,
    create_team,
    delete_team,
    get_team,
    list_teams,
    reorder_teams,
    set_agent_team,
    update_team,
)
from .messages import (  # noqa: F401
    COOLDOWN_SECONDS,
    DAILY_LIMIT,
    DuplicateMessage,
    LIMIT_MESSAGE,
    MAX_TEXT_LENGTH,
    MESSAGE_STATUSES,
    NotificationLimit,
    _CONVERSATION_PAGE,
    _NO_ID_LIMIT,
    _conversation_page,
    _message,
    _messages,
    abandon_pending_messages,
    agent_messages_page,
    attachment_last_used,
    count_agent_messages_between,
    delete_messages_before,
    fetch_messages,
    fetch_messages_after,
    get_message,
    last_sent,
    list_pins,
    message_by_client_id,
    message_ts,
    newest_message_id,
    owner_chats,
    owner_reply_reminder_due,
    record_message,
    record_notification,
    search_agent_messages,
    set_message_status,
    set_pinned,
)
from . import held  # noqa: F401,E402 - the hold queue and launch records
from .nodes import (  # noqa: F401
    delete_node,
    hash_token,
    hub_id,
    list_nodes,
    node_for_token,
    node_snapshot,
    save_node_snapshot,
    set_node_token,
    touch_node,
)
from .sightings import (  # noqa: F401
    forget_sighting,
    list_sightings,
    record_sightings,
    settle_deaths,
)
from .bundles import (  # noqa: F401
    AlreadyImported,
    _hub_state,
    apply_import,
    clear_reservation,
    hub_state,
    imported_report,
)
from .idle_compactions import (  # noqa: F401
    DEFAULT_SETTINGS as IDLE_COMPACT_DEFAULTS,
    claim_idle_compaction,
    finish_idle_compaction,
    idle_compact_settings,
    last_activity,
    last_idle_compaction,
    queens_and_supervisor,
    recent_idle_compactions,
    set_idle_compact_settings,
    undelivered_message,
)
