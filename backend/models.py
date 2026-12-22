from sqlalchemy import Column,Integer,String,ForeignKey,DateTime,UniqueConstraint,CheckConstraint,Text,Index
from database import Base
class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(100), nullable=False)
    city = Column(String(100), nullable=False)
    country = Column(String(100), nullable=False)
    username = Column(String(50), unique=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
class UserSession(Base):
    __tablename__ = "user_sessions"
    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    token_hash = Column(String(64), unique=True, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
class Conversation(Base):
    __tablename__="conversations"
    id=Column(Integer,primary_key=True,autoincrement=True)
    user1_id=Column(Integer,ForeignKey("users.id"),nullable=False)
    user2_id=Column(Integer,ForeignKey("users.id"),nullable=False)
    created_at=Column(DateTime(timezone=True),nullable=False)
    __table_args__=(
        UniqueConstraint("user1_id","user2_id",name="unique_conversation"),
        CheckConstraint("user1_id < user2_id",name="valid_conversation")
    )
class Message(Base):
    __tablename__="messages"
    id=Column(Integer,primary_key=True,autoincrement=True)
    conversation_id=Column(Integer,ForeignKey("conversations.id"),nullable=False)
    sender_id=Column(Integer,ForeignKey("users.id"),nullable=False)
    content=Column(Text,nullable=False)
    created_at=Column(DateTime(timezone=True),nullable=False)
    edited_at=Column(DateTime(timezone=True),nullable=True)
    __table_args__=(
        Index("idx_messages_conversation_id","conversation_id","id"),
    )
class UserRecovery(Base):
    __tablename__="user_recovery"
    user_id=Column(Integer,ForeignKey("users.id",ondelete="CASCADE"),primary_key=True)
    answers_hash=Column(String(255),nullable=False)
    reset_token_hash=Column(String(64),nullable=True,unique=True)
    reset_expires_at=Column(DateTime(timezone=True),nullable=True)
