class DatosFaltantesError(ValueError):
    """Excepción específica lanzada cuando los datos en BD son inexistentes o insuficientes para un snapshot."""
    def __init__(self, mensaje: str, codigo: str = "DATOS_FALTANTES"):
        super().__init__(mensaje)
        self.mensaje = mensaje
        self.codigo = codigo
