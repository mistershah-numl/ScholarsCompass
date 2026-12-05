# Scholar Compass LaTeX compile worker.
# Default is the full TeX Live scheme (~5 GB) because CV templates commonly rely
# on packages from collection-latexextra. Override with
#   --build-arg TEXLIVE_IMAGE=texlive/texlive:latest-medium
# for a smaller image if your templates allow it.
ARG TEXLIVE_IMAGE=texlive/texlive:latest-full
FROM ${TEXLIVE_IMAGE}

RUN apt-get update \
  && apt-get install -y --no-install-recommends nodejs \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --create-home --uid 10001 latex

WORKDIR /app
COPY lib.mjs server.mjs ./

ENV NODE_ENV=production \
    PORT=8080 \
    openin_any=p \
    openout_any=p \
    shell_escape=f

USER latex
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
