# Hayrok Integration Services - Architecture Diagram

## High-Level Architecture

```mermaid
graph TB
    subgraph "Edge Layer"
        CF[Cloudflare + Coraza WAF]
        ENVOY[Envoy API Gateway<br/>JWT/mTLS/Rate Limits<br/>Port: 10000]
    end

    subgraph "Integration Services - EKS"
        subgraph "Ingress Layer"
            WH[Webhook Ingress<br/>Stateless<br/>Port: 7000]
            WG[Webhook Guard<br/>Signature Verification]
        end

        subgraph "Orchestration Layer"
            CO[Connector Orchestrator<br/>Job Scheduling]
            JF[Job Framework<br/>Retry/DLQ]
        end

        subgraph "Source Connectors - Inbound"
            subgraph "DevOps & CI/CD"
                SC_GH[GitHub]
                SC_GL[GitLab]
                SC_JK[Jenkins]
                SC_AZ[Azure DevOps]
                SC_BB[Bitbucket]
            end
            
            subgraph "Security Scanners"
                SC_SN[Snyk]
                SC_DP[Dependabot]
                SC_TR[Trivy]
                SC_SQ[SonarQube]
            end
            
            subgraph "SIEM & Monitoring"
                SC_SP[Splunk]
                SC_EL[Elastic]
                SC_DG[Datadog]
                SC_CW[CloudWatch]
            end
        end

        subgraph "Destination Connectors - Outbound"
            subgraph "Ticketing & Workflow"
                DC_JR[Jira]
                DC_SN[ServiceNow]
                DC_LN[Linear]
                DC_AZ[Azure Boards]
            end
            
            subgraph "Communication"
                DC_SL[Slack]
                DC_TM[Teams]
                DC_EM[Email Alerts]
                DC_PD[PagerDuty]
            end
            
            subgraph "DevOps & CI/CD Status"
                DC_GHS[GitHub Status]
                DC_GLS[GitLab Status]
                DC_BBS[Bitbucket Status]
                DC_AZS[Azure DevOps Status]
            end
        end

        subgraph "Core Services"
            TE[Transform Engine<br/>JSONata/JQ]
            TM[Template Engine<br/>Handlebars]
            SB[Secrets Broker<br/>OAuth/JWT]
            PG[Policy Guard<br/>OPA]
            AM[Audit Module]
            MM[Metrics Module]
        end
    end

    subgraph "Event Spine - Kafka/MSK"
        K1[scan.created]
        K2[finding.validated]
        K3[score.updated]
        K4[risk.updated]
        K5[report.ready]
        K6[sca.ingested]
        K7[integration.inbound]
        K8[integration.outbound]
        K9[integration.event]
        K10[DLQ/Retry Topics]
    end

    subgraph "Data Plane"
        MDB[(MongoDB<br/>Configs/Runs)]
        S3[(S3<br/>Payload Archives)]
        OS[(OpenSearch<br/>Events/Logs)]
        VDB[(VectorDB<br/>Mapping Hints)]
    end

    subgraph "Observability"
        PROM[Prometheus<br/>Metrics]
        GRAF[Grafana<br/>Dashboards]
        JAEG[Jaeger<br/>Tracing]
        OT[OpenTelemetry]
    end

    subgraph "External Systems"
        EXT_CICD[CI/CD Platforms]
        EXT_TICK[Ticketing Systems]
        EXT_COMM[Communication Platforms]
        EXT_SIEM[SIEM/SOAR Systems]
        EXT_CLOUD[Cloud Providers]
    end

    %% Edge connections
    CF --> ENVOY
    ENVOY --> WH
    ENVOY --> PG

    %% Webhook flow
    WH --> WG
    WG --> S3
    WG --> K7

    %% DevOps & CI/CD flows
    EXT_CICD --> SC_GH
    EXT_CICD --> SC_GL
    EXT_CICD --> SC_JK
    EXT_CICD --> SC_AZ
    EXT_CICD --> SC_BB
    
    %% Security scanner flows
    SC_SN --> TE
    SC_DP --> TE
    SC_TR --> TE
    SC_SQ --> TE
    
    %% SIEM flows
    EXT_SIEM --> SC_SP
    EXT_SIEM --> SC_EL
    SC_SP --> TE
    SC_EL --> TE

    %% Transform to Kafka
    TE --> K6
    TE --> K7

    %% Orchestrator flows
    K7 --> CO
    CO --> JF
    
    %% Ticketing flows
    JF --> DC_JR
    JF --> DC_SN
    JF --> DC_LN
    JF --> DC_AZ
    DC_JR --> EXT_TICK
    DC_SN --> EXT_TICK
    DC_LN --> EXT_TICK
    
    %% Communication flows
    JF --> DC_SL
    JF --> DC_TM
    JF --> DC_EM
    JF --> DC_PD
    DC_SL --> EXT_COMM
    DC_TM --> EXT_COMM
    DC_EM --> EXT_COMM
    
    %% CI/CD status flows
    JF --> DC_GHS
    JF --> DC_GLS
    JF --> DC_BBS
    JF --> DC_AZS
    DC_GHS --> EXT_CICD
    DC_GLS --> EXT_CICD
    DC_BBS --> EXT_CICD
    DC_AZS --> EXT_CICD

    %% Core service interactions
    CO --> SB
    CO --> PG
    JF --> TM
    WG --> PG
    
    %% Audit and metrics
    WH --> AM
    CO --> AM
    JF --> AM
    AM --> OS
    
    MM --> PROM
    PROM --> GRAF
    
    %% OpenTelemetry
    OT --> JAEG
    OT --> PROM

    %% Data persistence
    CO --> MDB
    JF --> MDB
    K10 --> MDB

    %% Event spine connections
    K1 --> CO
    K2 --> CO
    K3 --> CO
    K4 --> CO
    K5 --> CO
    K8 --> OS
    K9 --> OS

    %% Color scheme by category
    style CF fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px,color:#1b5e20
    style ENVOY fill:#e3f2fd,stroke:#1565c0,stroke-width:2px,color:#0d47a1
    style K7 fill:#fff3e0,stroke:#f57c00,stroke-width:2px,color:#e65100
    style PG fill:#f3e5f5,stroke:#6a1b9a,stroke-width:2px,color:#4a148c
    style MDB fill:#fff8e1,stroke:#f9a825,stroke-width:2px,color:#f57f17
    style S3 fill:#fff8e1,stroke:#f9a825,stroke-width:2px,color:#f57f17
    style OS fill:#fff8e1,stroke:#f9a825,stroke-width:2px,color:#f57f17
```

## Connector Categories Overview

```mermaid
graph LR
    subgraph "DevOps & CI/CD Integrations"
        GH[<b>GitHub</b><br/>• Webhooks<br/>• Status Checks<br/>• PR Comments]
        GL[<b>GitLab</b><br/>• Merge Requests<br/>• Pipeline Status<br/>• Issues]
        JK[<b>Jenkins</b><br/>• Build Triggers<br/>• Job Status<br/>• Artifacts]
        AZ[<b>Azure DevOps</b><br/>• Pipelines<br/>• Work Items<br/>• Repos]
        BB[<b>Bitbucket</b><br/>• Pull Requests<br/>• Build Status<br/>• Comments]
    end
    
    subgraph "Ticketing & Workflow Systems"
        JR[<b>Jira</b><br/>• Issues<br/>• Epics<br/>• Sprints]
        SN[<b>ServiceNow</b><br/>• Incidents<br/>• Changes<br/>• Problems]
        LN[<b>Linear</b><br/>• Issues<br/>• Projects<br/>• Cycles]
        AB[<b>Azure Boards</b><br/>• Work Items<br/>• Backlogs<br/>• Sprints]
    end
    
    subgraph "Communication Platforms"
        SL[<b>Slack</b><br/>• Channels<br/>• DMs<br/>• Interactive Cards]
        TM[<b>Teams</b><br/>• Channels<br/>• Cards<br/>• Notifications]
        EM[<b>Email</b><br/>• Alerts<br/>• Reports<br/>• Digests]
        PD[<b>PagerDuty</b><br/>• Incidents<br/>• Escalations<br/>• On-Call]
    end

    %% Professional color coding
    style GH fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px,color:#1b5e20
    style GL fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px,color:#1b5e20
    style JK fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px,color:#1b5e20
    style AZ fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px,color:#1b5e20
    style BB fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px,color:#1b5e20
    
    style JR fill:#e3f2fd,stroke:#1565c0,stroke-width:2px,color:#0d47a1
    style SN fill:#e3f2fd,stroke:#1565c0,stroke-width:2px,color:#0d47a1
    style LN fill:#e3f2fd,stroke:#1565c0,stroke-width:2px,color:#0d47a1
    style AB fill:#e3f2fd,stroke:#1565c0,stroke-width:2px,color:#0d47a1
    
    style SL fill:#fff3e0,stroke:#f57c00,stroke-width:2px,color:#e65100
    style TM fill:#fff3e0,stroke:#f57c00,stroke-width:2px,color:#e65100
    style EM fill:#fff3e0,stroke:#f57c00,stroke-width:2px,color:#e65100
    style PD fill:#fff3e0,stroke:#f57c00,stroke-width:2px,color:#e65100
```

## Integration Capabilities Matrix

```mermaid
graph TB
    subgraph "Supported Integration Patterns"
        subgraph "Inbound (Source)"
            I1[Webhook Reception]
            I2[Polling/Scheduled]
            I3[Event Streaming]
            I4[API Queries]
        end
        
        subgraph "Processing"
            P1[Transform/Normalize]
            P2[Enrich/Correlate]
            P3[Filter/Route]
            P4[Aggregate/Batch]
        end
        
        subgraph "Outbound (Destination)"
            O1[Create Tickets]
            O2[Update Status]
            O3[Send Notifications]
            O4[Trigger Actions]
        end
    end

    I1 --> P1
    I2 --> P1
    I3 --> P1
    I4 --> P1
    
    P1 --> P2
    P2 --> P3
    P3 --> P4
    
    P4 --> O1
    P4 --> O2
    P4 --> O3
    P4 --> O4

    style I1 fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px,color:#1b5e20
    style I2 fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px,color:#1b5e20
    style I3 fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px,color:#1b5e20
    style I4 fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px,color:#1b5e20
    
    style P1 fill:#f3e5f5,stroke:#6a1b9a,stroke-width:2px,color:#4a148c
    style P2 fill:#f3e5f5,stroke:#6a1b9a,stroke-width:2px,color:#4a148c
    style P3 fill:#f3e5f5,stroke:#6a1b9a,stroke-width:2px,color:#4a148c
    style P4 fill:#f3e5f5,stroke:#6a1b9a,stroke-width:2px,color:#4a148c
    
    style O1 fill:#fff3e0,stroke:#f57c00,stroke-width:2px,color:#e65100
    style O2 fill:#fff3e0,stroke:#f57c00,stroke-width:2px,color:#e65100
    style O3 fill:#fff3e0,stroke:#f57c00,stroke-width:2px,color:#e65100
    style O4 fill:#fff3e0,stroke:#f57c00,stroke-width:2px,color:#e65100
```

## Deployment Architecture

```mermaid
graph TB
    subgraph "AWS Infrastructure"
        subgraph "Network Layer"
            VPC[VPC]
            IGW[Internet Gateway]
            NAT[NAT Gateway]
            ALB[Application Load Balancer]
        end

        subgraph "Compute - EKS Cluster"
            subgraph "Node Group 1 - Gateway"
                ENVPOD[Envoy Pods<br/>Port: 10000]
                OPAPOD[OPA Pods<br/>Port: 9191]
            end
            
            subgraph "Node Group 2 - Services"
                POD1[Integration Services Pods<br/>Port: 7000]
                POD2[Webhook Ingress Pods]
                POD3[Connector Worker Pods]
            end
            
            subgraph "Node Group 3 - Data"
                POD4[Kafka Pods]
                POD5[MongoDB Pods]
                POD6[Redis Pods]
            end
            
            subgraph "Node Group 4 - Observability"
                POD7[Prometheus/Grafana]
                POD8[OpenSearch]
                POD9[Jaeger]
            end
        end

        subgraph "Storage"
            EBS[EBS Volumes]
            S3B[S3 Buckets]
            EFS[EFS File System]
        end

        subgraph "Security"
            KMS[KMS Keys]
            SM[Secrets Manager]
            IAM[IAM Roles]
        end
    end

    IGW --> ALB
    ALB --> ENVPOD
    ENVPOD --> OPAPOD
    ENVPOD --> POD1
    POD1 --> POD4
    POD1 --> POD5
    POD1 --> POD6
    POD1 --> S3B
    POD1 --> SM
    POD1 --> KMS
    
    POD4 --> EBS
    POD5 --> EBS
    POD8 --> EFS

    %% Professional color scheme with good contrast
    style VPC fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px,color:#1b5e20
    style ALB fill:#fff3e0,stroke:#f57c00,stroke-width:2px,color:#e65100
    style KMS fill:#ffebee,stroke:#c62828,stroke-width:2px,color:#b71c1c
    style ENVPOD fill:#e3f2fd,stroke:#1565c0,stroke-width:2px,color:#0d47a1
    style S3B fill:#fff8e1,stroke:#f9a825,stroke-width:2px,color:#f57f17
    style SM fill:#f3e5f5,stroke:#6a1b9a,stroke-width:2px,color:#4a148c
```

## Connector Categories & Features

| Category | Platforms | Key Features |
|----------|-----------|--------------|
| **DevOps & CI/CD** | GitHub, GitLab, Jenkins, Azure DevOps, Bitbucket | • Webhook reception<br/>• Build status updates<br/>• PR/MR comments<br/>• Pipeline triggers<br/>• Artifact management |
| **Ticketing & Workflow** | Jira, ServiceNow, Linear, Azure Boards | • Issue creation/update<br/>• Sprint management<br/>• Custom fields<br/>• Workflow transitions<br/>• Bulk operations |
| **Communication** | Slack, Teams, Email, PagerDuty | • Real-time notifications<br/>• Interactive cards<br/>• Channel/DM messages<br/>• Escalation policies<br/>• Rich formatting |
| **Security Scanners** | Snyk, Dependabot, Trivy, SonarQube | • Vulnerability ingestion<br/>• SBOM processing<br/>• Policy evaluation<br/>• Risk scoring<br/>• Auto-remediation |
| **SIEM & Monitoring** | Splunk, Elastic, Datadog, CloudWatch | • Event correlation<br/>• Alert ingestion<br/>• Metric collection<br/>• Log aggregation<br/>• Incident response |

## Color Legend

| Component | Color | Purpose |
|-----------|-------|---------|
| 🟢 Green | DevOps & CI/CD | Development and deployment platforms |
| 🔵 Blue | Ticketing & Workflow | Issue tracking and workflow management |
| 🟠 Orange | Communication | Messaging and notification platforms |
| 🟣 Purple | Security & Policies | Security scanning and policy enforcement |
| 🟡 Yellow | Storage & Data | Data persistence and archival |
| 🔴 Red | Critical Security | Encryption and key management |

The architecture has been organized to clearly show the three main connector categories as requested:
- **DevOps & CI/CD**: GitHub, GitLab, Jenkins, Azure DevOps, Bitbucket
- **Ticketing & Workflow**: Jira, ServiceNow, Linear, Azure Boards
- **Communication**: Slack, Teams, Email Alerts, PagerDuty