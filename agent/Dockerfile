FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 MODE=webhook PORT=8080
# Node renders invoice PDFs with the dashboard's own template (invoice/dist, built by invoice/build.sh).
RUN apt-get update && apt-get install -y --no-install-recommends nodejs && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY main.py .
COPY steermaster_agent ./steermaster_agent
COPY invoice/dist ./invoice/dist
USER nobody
CMD ["python", "main.py"]
