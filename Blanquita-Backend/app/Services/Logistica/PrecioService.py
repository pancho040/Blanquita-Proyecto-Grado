from typing import Any
from sqlalchemy.orm import Session
from app.Repository.Logistica.PrecioRepository import PrecioRepository


class PrecioService:
    def __init__(self, db: Session):
        self.repo = PrecioRepository(db)

    def ListarPreciosVigentes(self, id_sucursal: int = 1) -> list[dict]:
        return self.repo.ListarPreciosVigentes(id_sucursal)

    def GuardarPrecio(
        self,
        dto: Any,
        id_usuario: int | None = None,
        nombre_usuario: str | None = None,
    ) -> dict:
        datos = dto.model_dump() if hasattr(dto, "model_dump") else dict(dto)
        return self.repo.GuardarPrecio(datos, id_usuario=id_usuario, nombre_usuario=nombre_usuario)

    def ListarHistorialPrecios(self, id_presentacion: int, id_sucursal: int = 1) -> list[dict]:
        return self.repo.ListarHistorialPrecios(id_presentacion, id_sucursal)
