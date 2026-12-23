# Mumbai scanner

The Mumbai document API is `https://czguffedj3.execute-api.ap-south-1.amazonaws.com`.
The deployment script targets AWS account `675396683164`, region `ap-south-1`, and profile `familykit-mumbai`.
It provisions the scanner and legacy document uploader, separate DynamoDB tables, a private encrypted S3 bucket, and a Cognito-authorized HTTP API. The scanner stream handles queued uploads. Existing scanner prompts and category-specific screens are reused.

For the testing deployment, open Lambda `familykit-mumbai-scanner`, Configuration, Environment variables. Replace the `{}` value of `GOOGLE_SERVICE_ACCOUNT_JSON` with the complete Google service-account JSON. Keep the other variables as configured. The Google project is obtained from the JSON, and the preconfigured model is `gemini-3.5-flash-lite` using Vertex AI's global endpoint. The service account must have Vertex AI access. Lambda limits the combined environment variables to 4 KB. Never place the credential in the frontend or repository.

The original document upload and authenticated storage tests can run without the credential. Real extraction accuracy and Google authentication can only be verified after the credential is configured. The global Google endpoint does not guarantee processing within Mumbai.

The existing scanner test suite includes mock-based tests. Document-level Manage Access uses the existing Mumbai connections Lambda. `scripts/enable-mumbai-document-sharing.py` configures its scanner and uploader table and bucket variables and grants read-only access to those tables and finalized objects. `scripts/test-mumbai-document-sharing.py` exercises the existing permissions, grant, view, download, share and revocation endpoints with synthetic accounts and files. The scanner and uploader APIs remain owner-scoped.
