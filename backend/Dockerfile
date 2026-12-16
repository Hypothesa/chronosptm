FROM python:3.11-slim

# Set the working directory inside the container
WORKDIR /app

# Do not generate .pyc files and do not buffer stdout/stderr
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# /app mirrors the repository root, so `backend` and `data_pipeline` import the
# same way here, in the tests and in a local checkout.
ENV PYTHONPATH=/app
ENV ALEMBIC_CONFIG=/app/backend/alembic.ini

# Copy requirements file and install Python dependencies. Upgrade pip to avoid potential bugs with old versions.
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r /app/backend/requirements.txt

# Copy the two Python packages (the build context is the repository root)
COPY backend /app/backend
COPY data_pipeline /app/data_pipeline

# Expose the port FastAPI will run on
EXPOSE 8000

# By default run the FastAPI application in reload mode for development
CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]
