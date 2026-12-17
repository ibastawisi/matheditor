FROM python:3.11-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
# torch/torchvision come from the CPU-only index via --index-url, so the CUDA
# build on PyPI is never a candidate; everything else installs from PyPI.
RUN --mount=type=cache,id=pip,target=/root/.cache/pip \
    pip install \
      torch==2.14.0+cpu torchvision==0.29.0+cpu \
      --index-url https://download.pytorch.org/whl/cpu \
  && pip install -r requirements.txt

COPY server.py .
EXPOSE 5001
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "5001"]
