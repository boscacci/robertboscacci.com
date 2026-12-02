import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
const sns = new SNSClient({region:'us-east-1'});
export async function notify(event) {
  const {alarmName,state} = event.detail ?? {};
  if (!alarmName?.startsWith(process.env.ALARM_PREFIX) || state?.value !== 'ALARM') return;
  await sns.send(new PublishCommand({TopicArn:process.env.TOPIC, Subject:'How Long operator alert',
    Message:JSON.stringify({alarm:alarmName,environment:process.env.ENVIRONMENT,
      action:'Inspect the How Long Lambda logs in us-west-2. For projection errors, compare S3 reset revisions and retry the projection. For owner errors, check the private listener and node enrollment.'})}));
}
