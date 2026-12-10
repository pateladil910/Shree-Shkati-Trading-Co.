from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, Field

from app.chatbot import SUGGESTIONS_EN, SUGGESTIONS_GU, generate_chat_reply
from app.config import get_config


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=600)
    session_id: str = Field(default="web-guest", min_length=1, max_length=80)
    language: str = Field(default="en", pattern="^(en|gu)$")
    context: dict[str, Any] = Field(default_factory=dict)


class ChatResponse(BaseModel):
    reply: str
    intent: str
    language: str
    suggestions: list[str]
    action: dict[str, Any] | None = None
    source: str = "grounded_engine"


app = FastAPI(
    title="RETINA RICE AI Assistant",
    version="1.0.0",
    description="Workable Python FastAPI chatbot microservice for RETINA RICE",
)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "retina-rice-ai"}


@app.get("/suggestions")
async def suggestions(language: str = "en") -> dict[str, list[str]]:
    return {"suggestions": SUGGESTIONS_GU if language == "gu" else SUGGESTIONS_EN}


@app.post("/chat", response_model=ChatResponse)
async def chat(payload: ChatRequest) -> ChatResponse:
    cfg = get_config()
    result = await generate_chat_reply(
        message=payload.message,
        requested_language=payload.language,
        context=payload.context,
        config=cfg,
    )
    return ChatResponse(**result)
