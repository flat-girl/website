# Flat Girl infrastructure

Updated December 22, 2026. Solid arrows show the existing architecture.
Dashed arrows show Flatspace connections still to release. The beta Flatspace
API and storage are deployed. Local upload, queue access and pending photo
privacy passed. The local admin proxy is implemented. Authenticated
dashboard verification is pending. The production Flatspace role exists, but its
application stack has not been deployed.

```mermaid
flowchart TB
    visitor["Visitor"] --> site["Storefront CloudFront<br/>beta with Basic Auth or production"]
    site --> router["Lambda@Edge routing and beta auth"]
    router --> files["Private S3 site files<br/>one bucket per environment"]
    visitor --> imageCDN["Shared image CloudFront"]
    imageCDN --> variants["S3 product variants"]
    visitor --> shop["Shopify Storefront API and checkout"]
    visitor --> signup["Signup API Gateway and Node Lambda<br/>one per environment"]
    signup --> turnstile["Cloudflare Turnstile<br/>hosted signup widget"]
    signup --> brevo["Brevo"]
    signup --> alerts["Notification SQS and Lambda"]
    alerts --> ses["Amazon SES"]
    site --> tracking["Lambda@Edge page views"]
    tracking --> events["Meta SQS and worker Lambda"]
    signup --> events
    events --> meta["Meta Conversions API"]
    events --> history["DynamoDB event tables"]

    staff["Staff"] --> dash["Admin CloudFront and edge auth"]
    dash --> staticAdmin["Private admin S3 site"]
    dash --> metrics["Metrics API Gateway and Lambda"]
    metrics --> history
    metrics --> cache["DynamoDB metrics cache"]

    subgraph beta["Flatspace beta"]
        betaApi["API Gateway and Node Lambda<br/>separate visitor and moderator routes"]
        betaApi --> betaPhotos["Private S3 photos"]
        betaApi --> betaPosts["DynamoDB submissions"]
    end
    subgraph prod["Flatspace production · pending M4"]
        prodApi["API Gateway and Node Lambda"]
        prodApi -.-> prodPhotos["Private S3 photos"]
        prodApi -.-> prodPosts["DynamoDB submissions"]
    end
    local["Local Nuxt or static preview<br/>loopback proxy"] --> betaApi
    staff --> localAdmin["Local admin Nuxt · /flatspace/"]
    localAdmin -->|default| demo["In-memory demo queue"]
    localAdmin -->|opt-in beta| moderator["Loopback moderation proxy<br/>admin Basic Auth"]
    moderator -->|beta moderator routes only| betaApi
    moderator -.->|M3 score, emoji and replacement photo PATCH| betaApi
    betaApi -.->|M3 stage replacement and retire old photo| betaPhotos
    cli["Moderator test client"] --> betaApi
    local --> localWidget["Cloudflare Turnstile<br/>dedicated local widget"]
    betaApi -->|verify local submissions| localWidget
    betaApi -.->|verify hosted submissions| turnstile
    betaApi --> params["SSM SecureString<br/>auth verifiers and service secrets"]
    signup --> params
    metrics --> params
    router --> params
    dash -.-> betaApi
    dash -.-> prodApi
    site -.-> betaApi
    site -.-> prodApi
    local -.->|read only| prodApi
    prodApi -.-> turnstile
    prodApi -.-> params

    tools["Operator tools and CDK"] --> cfn["CloudFormation and scoped IAM roles"]
    tools --> sources["Private S3 sources, site archives<br/>and Lambda packages"]
    tools --> variants
    cfn --> betaApi
    cfn -.-> prodApi
```

Route 53 and ACM supply the hosted names and certificates. The storefront,
signup, Meta and notification paths repeat for beta and production. The
diagram groups those pairs to keep the shared admin and image services visible.
CloudWatch receives service logs. The Meta and notification queues have
dead-letter queues.

Flatspace photos never enter the shared product CDN. Both public and private
image requests go through the Flatspace API. Only accepted posts are public.
The local storefront proxy forwards visitor calls only. The separate
[local admin proxy](ADMIN.md#flatspace-moderation) accepts moderator requests
only for beta. Neither the local analytics demo nor the deployed metrics
service accesses submissions. Local submissions use the
dedicated widget and its beta-only SSM secret. Hosted Flatspace will reuse
the signup widget with a separate action. The moderator client uses admin
credentials directly against the selected workspace.

The [M3 beta update](plans/flatspace-m3-plan.md#beta-service-update) is pending.
It validates moderator replacements, saves a new private photo, switches
the submission to it conditionally and removes the previous photo. Public
reads still require acceptance. No additional service or permission is needed.

See [hosting](HOSTING.md), [access](ACCESS.md), [local Flatspace setup](DEVELOPMENT.md#flatspace)
and the [first beta service rollout](workflows/20261221_FLATSPACE_M2.md).
