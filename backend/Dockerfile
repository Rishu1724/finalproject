FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1
ENV TESSERACT_CMD=tesseract
ENV OMP_THREAD_LIMIT=1

RUN apt-get update \
    && apt-get install --no-install-recommends -y tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt

COPY backend/ /app/backend/
COPY rules/ /app/rules/
COPY legal-sources/source-manifest.json /app/legal-sources/source-manifest.json
COPY data/expiry_references/ /app/data/expiry_references/

EXPOSE 8000

CMD ["sh", "-c", "uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
