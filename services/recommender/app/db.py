from pymongo import MongoClient
from pymongo.database import Database


def connect(uri: str, **options) -> Database:
    return MongoClient(uri, tz_aware=True, **options).get_default_database("dcic_flix")
