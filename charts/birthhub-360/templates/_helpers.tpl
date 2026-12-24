{{/*
Expand the name of the chart.
*/}}
{{- define "birthhub-360.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
We truncate at 63 chars because some Kubernetes name fields are limited to this (by the DNS naming spec).
If release name contains chart name it will be used as a full name.
*/}}
{{- define "birthhub-360.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "birthhub-360.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "birthhub-360.labels" -}}
helm.sh/chart: {{ include "birthhub-360.chart" . }}
{{ include "birthhub-360.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "birthhub-360.selectorLabels" -}}
app.kubernetes.io/name: {{ include "birthhub-360.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/* Nome do Secret consumido via envFrom: existingSecret (operador/External
     Secrets, chart não cria nem apaga) ou o gerenciado pelo chart. */}}
{{- define "birthhub-360.secretName" -}}
{{- if .Values.existingSecret }}{{ .Values.existingSecret }}{{ else }}{{ include "birthhub-360.fullname" . }}-secret{{ end }}
{{- end }}

{{- define "birthhub-360.configName" -}}
{{- if .Values.existingConfigMap }}{{ .Values.existingConfigMap }}{{ else }}{{ include "birthhub-360.fullname" . }}-config{{ end }}
{{- end }}

{{- define "birthhub-360.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}{{ default (include "birthhub-360.fullname" .) .Values.serviceAccount.name }}{{ else }}{{ default "default" .Values.serviceAccount.name }}{{ end }}
{{- end }}

{{/* Fonte única das portas web/worker (FIX-KUBERNETES-11): env.PORT e
     env.WORKER_HEALTH_PORT são o que o processo escuta (ConfigMap via envFrom),
     então containerPort/targetPort/NetworkPolicy derivam daqui — trocar a
     porta no env propaga para todos os recursos em vez de quebrar o
     roteamento silenciosamente. Faixa/distinção validadas em validations.yaml
     e no values.schema.json. Com existingConfigMap, o chart não lê o
     ConfigMap do operador: env.PORT/WORKER_HEALTH_PORT em values precisam
     refletir o que está lá. */}}
{{- define "birthhub-360.webPort" -}}
{{- int (index .Values.env "PORT") -}}
{{- end -}}

{{- define "birthhub-360.workerPort" -}}
{{- int (index .Values.env "WORKER_HEALTH_PORT") -}}
{{- end -}}
