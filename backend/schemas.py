from pydantic import BaseModel,Field,field_validator
from typing import Annotated
from unicodedata import normalize
class SecurityAnswers(BaseModel):
    answers:list[Annotated[str,Field(min_length=1,max_length=128)]]=Field(min_length=3,max_length=3)
    @field_validator("answers")
    @classmethod
    def normalize_answers(cls,values):
        answers=[" ".join(normalize("NFKC",v).casefold().split()) for v in values]
        if not all(answers) or len(set(answers))!=3:
            raise ValueError("Enter three different, non-empty answers")
        return answers
class RecoverySetup(SecurityAnswers):
    current_password:str=Field(min_length=1,max_length=128)
class RecoveryCheck(SecurityAnswers):
    username:str=Field(min_length=1,max_length=50)
class ResetPassword(BaseModel):
    reset_token:str=Field(min_length=43,max_length=43)
    new_password:str=Field(min_length=8,max_length=128)
class SignupRequest(SecurityAnswers):
    name: str = Field(min_length=1, max_length=100)
    city: str = Field(min_length=1, max_length=100)
    country: str = Field(min_length=1, max_length=100)
    username: str = Field(min_length=3, max_length=50)
    password: str = Field(min_length=8, max_length=128)
class SigninRequest(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=1, max_length=128)
class ConversationCreate(BaseModel):
    other_user_id:int=Field(gt=0)
class MessageEdit(BaseModel):
    content:str=Field(min_length=1,max_length=2000)
    @field_validator("content",mode="before")
    @classmethod
    def validate_content(cls,value):
        if isinstance(value,str):
            return value.strip()
        return value
class MessageCreate(MessageEdit):
    conversation_id:int=Field(gt=0)
