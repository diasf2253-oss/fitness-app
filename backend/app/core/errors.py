"""Coded API errors: an English `detail` for people reading logs, plus a short
`code` (and `params`) the app translates into the user's language.

Response body: {"detail": "Routine not found", "code": "not_found",
"params": {"what": "routine"}}. `detail` stays a plain string, so anything that
already reads it keeps working. The phone's on-device twin throws the same
codes (frontend/src/local/api/util.js `LocalApiError`), and the frontend's
message catalog lives under `errors.*` in frontend/src/i18n/*.json.
"""
import json

from fastapi import HTTPException, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


CALORIE_FIELDS = {"calorie_target", "calorie_floor"}


class AppError(HTTPException):
    """An HTTPException that also carries a translatable code."""

    def __init__(self, status_code: int, code: str, detail: str, **params):
        super().__init__(status_code=status_code, detail=detail)
        self.code = code
        self.params = params


def not_found(what: str) -> AppError:
    """404 for a missing row. `what` is a key like "routine" or "session_exercise"."""
    return AppError(404, "not_found", f"{what.replace('_', ' ').capitalize()} not found", what=what)


async def app_error_handler(_request: Request, exc: AppError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail, "code": exc.code, "params": exc.params},
        headers=getattr(exc, "headers", None),
    )


async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    """FastAPI's usual 422 body (the `detail` list is unchanged), plus
    code "invalid" so the app can show one translated sentence instead of
    the raw field list. `params.fields` names the offending body fields."""
    response = await request_validation_exception_handler(request, exc)
    body = json.loads(response.body)
    errors = exc.errors()
    fields = sorted({str(e.get("loc", [None])[-1]) for e in errors})
    if fields and set(fields) <= CALORIE_FIELDS and all(e.get("type") == "greater_than_equal" for e in errors):
        # The 1,600 kcal minimum gets its own message (CLAUDE.md: never below 1,600).
        body.update(code="calorie_min", params={"min": errors[0]["ctx"]["ge"]})
    else:
        body.update(code="invalid", params={"fields": fields})
    return JSONResponse(status_code=response.status_code, content=body)
