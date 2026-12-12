'use client';

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AlertCircle, CheckCircle2, ExternalLink, Loader2, Mail, Send } from 'lucide-react';
import { toast } from 'sonner';
import { useSendTemplateEmail } from '../../hooks/useDocumentQueries';
import { SendTemplateEmailResponse, TemplateSummaryDto } from '../../types';

interface SendTemplateEmailModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templateId?: string;
  templateName?: string;
  templates?: TemplateSummaryDto[];
}

export function SendTemplateEmailModal({
  open,
  onOpenChange,
  templateId,
  templateName,
  templates = [],
}: SendTemplateEmailModalProps) {
  const sendEmail = useSendTemplateEmail();

  const [selectedTemplateId, setSelectedTemplateId] = React.useState(templateId || '');
  const [recipientName, setRecipientName] = React.useState('');
  const [recipientEmail, setRecipientEmail] = React.useState('');
  const [designation, setDesignation] = React.useState('');
  const [salary, setSalary] = React.useState('');
  const [joiningDate, setJoiningDate] = React.useState('');
  const [lastWorkingDate, setLastWorkingDate] = React.useState('');
  const [subject, setSubject] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [sentResult, setSentResult] = React.useState<SendTemplateEmailResponse | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (justOpened) {
      setSelectedTemplateId(templateId || templates[0]?.id || '');
      setSentResult(null);
      setErrorMessage(null);
    }
  }, [open, templateId, templates]);

  const activeTemplateName =
    templateName ||
    templates.find((t) => t.id === selectedTemplateId)?.name ||
    'Selected Template';

  const handleResetRecipient = () => {
    setRecipientName('');
    setRecipientEmail('');
    setSentResult(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetTemplateId = templateId || selectedTemplateId;
    if (!targetTemplateId) {
      toast.error('Please select a template first.');
      return;
    }
    if (!recipientName.trim() || !recipientEmail.trim()) {
      toast.error('Please enter both Recipient Name and Email.');
      return;
    }

    setErrorMessage(null);
    try {
      const result = await sendEmail.mutateAsync({
        templateId: targetTemplateId,
        data: {
          recipientName: recipientName.trim(),
          recipientEmail: recipientEmail.trim(),
          designation: designation.trim() || undefined,
          salary: salary.trim() || undefined,
          joiningDate: joiningDate.trim() || undefined,
          lastWorkingDate: lastWorkingDate.trim() || undefined,
          subject: subject.trim() || undefined,
          message: message.trim() || undefined,
        },
      });
      setSentResult(result);
      toast.success(`Email sent to ${result.recipientEmail}`);
    } catch (error: any) {
      const status = error?.response?.status;
      const backendMsg = error?.response?.data?.message;
      const msg =
        status === 404
          ? 'Email endpoint not found (404). Please restart `pnpm dev` so the backend loads the new `/templates/:id/send-email` route.'
          : backendMsg || error?.message || 'Failed to send document email.';
      setErrorMessage(msg);
      toast.error(msg);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-primary" />
            Send Document via Email
          </DialogTitle>
          <DialogDescription>
            Generates a PDF from <strong>{activeTemplateName}</strong> using the
            recipient details below and sends it as an email attachment.
          </DialogDescription>
        </DialogHeader>

        {sentResult ? (
          <div className="space-y-4 py-2">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                {sentResult.isTestEmail ? 'Test Email Sent (Ethereal Inbox)' : 'Email Sent Successfully'}
              </div>
              <p>
                <strong>To:</strong> {sentResult.recipientName} ({sentResult.recipientEmail})
              </p>
              <p>
                <strong>Subject:</strong> {sentResult.subject}
              </p>
              <p>
                <strong>Attachment:</strong> {sentResult.filename}
              </p>
              {sentResult.versionUsed && (
                <p>
                  <strong>Template Version:</strong> {sentResult.versionUsed}
                </p>
              )}

              {sentResult.previewUrl && (
                <div className="pt-2">
                  <a
                    href={sentResult.previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-800"
                  >
                    Open Test Email in Browser
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={handleResetRecipient}>
                Send to Another Person
              </Button>
              <Button type="button" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMessage && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}
            {!templateId && templates.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="template-select">Template</Label>
                <Select
                  value={selectedTemplateId}
                  onValueChange={setSelectedTemplateId}
                >
                  <SelectTrigger id="template-select">
                    <SelectValue placeholder="Choose a template" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name} ({t.status})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="recipient-name">Recipient Name *</Label>
                <Input
                  id="recipient-name"
                  placeholder="e.g. Arun Kumar"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="recipient-email">Recipient Email *</Label>
                <Input
                  id="recipient-email"
                  type="email"
                  placeholder="e.g. arun@example.com"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="offer-designation">Role / Designation</Label>
                <Input
                  id="offer-designation"
                  placeholder="Software Engineer"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="offer-salary">Salary / CTC</Label>
                <Input
                  id="offer-salary"
                  placeholder="8,00,000 LPA"
                  value={salary}
                  onChange={(e) => setSalary(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="offer-joining">Joining Date</Label>
                <Input
                  id="offer-joining"
                  placeholder="01 May 2026"
                  value={joiningDate}
                  onChange={(e) => setJoiningDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="offer-last-working">Last Working Date</Label>
                <Input
                  id="offer-last-working"
                  placeholder="31 Dec 2026 (Termination/Exit)"
                  value={lastWorkingDate}
                  onChange={(e) => setLastWorkingDate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="email-subject">Email Subject (Optional)</Label>
              <Input
                id="email-subject"
                placeholder={`${activeTemplateName}`}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="email-message">Email Message (Optional)</Label>
              <Textarea
                id="email-message"
                rows={3}
                placeholder={`Please find attached your ${activeTemplateName}...`}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={sendEmail.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={sendEmail.isPending}>
                {sendEmail.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Generating PDF & Sending...
                  </>
                ) : (
                  <>
                    <Send className="mr-2 h-4 w-4" />
                    Send Email
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
