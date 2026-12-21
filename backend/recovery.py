import json
from datetime import datetime,timedelta,timezone
from fastapi import HTTPException
from database import SessionLocal
from models import User,UserRecovery,UserSession
from security import generate_token,hash_password,hash_token,verify_password
IST=timezone(timedelta(hours=5,minutes=30))
# A single Argon2 hash covers all three answers in question order.
def answer_text(answers):
    return json.dumps(answers,ensure_ascii=False,separators=(",",":"))
def make_answers_hash(answers):
    if not all(answers):
        raise HTTPException(400,"Please answer all three questions.")
    return hash_password(answer_text(answers))
dummy_hash=hash_password(generate_token())
def save_answers(db,user,data):
    # A password change and an answer update must never race.
    account=db.query(User).filter_by(id=user.id).populate_existing().with_for_update().one()
    if not verify_password(data.current_password,account.password_hash):
        raise HTTPException(403,"Check your current password.")
    record=db.get(UserRecovery,account.id,with_for_update=True)
    if record is None:
        record=UserRecovery(user_id=account.id)
        db.add(record)
    record.answers_hash=make_answers_hash(data.answers)
    record.reset_token_hash=None
    record.reset_expires_at=None
    db.commit()
def check_answers(db,data):
    record=db.query(UserRecovery).join(User).filter(User.username==data.username).with_for_update(of=UserRecovery).first()
    matches=verify_password(answer_text(data.answers),record.answers_hash if record else dummy_hash)
    if not record or not matches:
        raise HTTPException(400,"Incorrect username or answers.")
    token=generate_token()
    record.reset_token_hash=hash_token(token)
    record.reset_expires_at=datetime.now(IST)+timedelta(minutes=5)
    db.commit()
    return token
def change_password(data):
    digest=hash_token(data.reset_token)
    with SessionLocal() as db:
        # Recheck the token inside the password change transaction.
        account=db.query(User).join(UserRecovery).filter(UserRecovery.reset_token_hash==digest).with_for_update(of=User).first()
        record=db.get(UserRecovery,account.id,with_for_update=True) if account else None
        if not record or record.reset_token_hash!=digest or not record.reset_expires_at or record.reset_expires_at<=datetime.now(IST):
            raise HTTPException(400,"Reset expired or already used. Verify your answers again.")
        if verify_password(data.new_password,account.password_hash):
            raise HTTPException(409,"Choose a password different from your current password.")
        account.password_hash=hash_password(data.new_password)
        record.reset_token_hash=None
        record.reset_expires_at=None
        sessions=db.query(UserSession).filter_by(user_id=account.id)
        revoked={s.token_hash for s in sessions.all()}
        sessions.delete(synchronize_session=False)
        db.commit()
        return revoked
