import uuid
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field, StrictBool


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


class CreateAccount(Contract):
    email: str = Field(min_length=3, max_length=254)
    display_name: str = Field(min_length=1, max_length=160)
    role: Literal["teacher", "student"]
    group_id: uuid.UUID | None = None
    teacher_id: uuid.UUID | None = None


class SetActive(Contract):
    active: StrictBool


def account_router(service):
    router = APIRouter()

    def token(request):
        return request.cookies.get("smart_joba_session")

    @router.get("/api/scopes/{scope_id}/accounts")
    def accounts(scope_id: uuid.UUID, request: Request):
        return service.list(token(request), scope_id)

    @router.post("/api/scopes/{scope_id}/accounts")
    def create(scope_id: uuid.UUID, body: CreateAccount, request: Request):
        return service.create(token(request), scope_id, body.model_dump(mode="json"), request.state.request_id)

    @router.post("/api/scopes/{scope_id}/accounts/{user_id}/password-reset")
    def reset(scope_id: uuid.UUID, user_id: uuid.UUID, request: Request):
        return service.reset_password(token(request), scope_id, user_id, request.state.request_id)

    @router.post("/api/scopes/{scope_id}/accounts/{user_id}/active")
    def active(scope_id: uuid.UUID, user_id: uuid.UUID, body: SetActive, request: Request):
        return service.set_active(token(request), scope_id, user_id, body.active, request.state.request_id)

    return router
