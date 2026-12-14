from fastapi import FastAPI, Depends
from sqlalchemy.orm import Session
from database import Base, engine, get_db
from models import User
Base.metadata.create_all(bind=engine)
app = FastAPI()
@app.get("/health")
def health():
    return {"status": "Backend is running"}
@app.get("/api/username/availability")
def check_username(username: str, db: Session = Depends(get_db)):
    existing_user = db.query(User).filter(User.username == username).first()
    if existing_user:
        return {"available": False, "message": "Username already exists"}
    return {"available": True, "message": "Username is available"}