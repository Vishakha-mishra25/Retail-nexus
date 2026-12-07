from fastapi import APIRouter, Depends, HTTPException, Query

from backend.app.api.auth import require_current_user
from backend.app.notifications.notification_service import NotificationService

router = APIRouter(prefix="/api/v1/notifications", tags=["notifications"])


@router.get("")
def list_notifications(
    user=Depends(require_current_user),
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    unread_only: bool = Query(default=False),
):
    return NotificationService().list_for_user(
        user["id"], limit=limit, offset=offset, unread_only=unread_only
    )


@router.patch("/{notification_id}/read")
def mark_notification_read(
    notification_id: str,
    user=Depends(require_current_user),
):
    item = NotificationService().mark_read(notification_id, user["id"])
    if item is None:
        raise HTTPException(status_code=404, detail="Notification not found.")
    return item


@router.post("/read-all")
def mark_all_notifications_read(user=Depends(require_current_user)):
    updated = NotificationService().mark_all_read(user["id"])
    return {"status": "ok", "updated": updated}
