import os
import tempfile

import boto3

s3 = boto3.client("s3")
BUCKET = os.environ["MEDIA_BUCKET"]


def download(key: str) -> str:
    fd, path = tempfile.mkstemp(suffix=os.path.splitext(key)[1])
    os.close(fd)
    s3.download_file(BUCKET, key, path)
    return path


def upload(path: str, key: str, content_type: str) -> None:
    s3.upload_file(path, BUCKET, key, ExtraArgs={"ContentType": content_type})
