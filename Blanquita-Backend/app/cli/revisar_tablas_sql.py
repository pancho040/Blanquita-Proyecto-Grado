from app.Config.supabase import get_db
from sqlalchemy import text

db = next(get_db())

tables = db.execute(text("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name")).scalars().all()
print("TODAS LAS TABLAS EN PUBLIC:")
for t in tables:
    print(f"- {t}")
