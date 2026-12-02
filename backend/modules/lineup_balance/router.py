from fastapi import APIRouter
from .solver import router as solver_router

router = APIRouter(prefix="/lineup", tags=["lineup"])
router.include_router(solver_router)
