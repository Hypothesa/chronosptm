FROM python:3.11-slim

# Set the working directory inside the container
WORKDIR /app

# Do not generate .pyc files and do not buffer stdout/stderr
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# Copy requirements file and install Python dependencies. Upgrade pip to avoid potential bugs with old versions.
COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r /app/requirements.txt

# Copy the backend source code into the container
COPY . /app

# Expose the port FastAPI will run on
EXPOSE 8000

# By default run the FastAPI application in reload mode for development
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]