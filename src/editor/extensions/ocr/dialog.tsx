import { UploadFile, ContentPaste } from "@mui/icons-material";
import { Dialog, DialogTitle, DialogContent, Button, TextField, LinearProgress, DialogActions } from "@mui/material";
import { PASTE_COMMAND } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { useState, useCallback } from "react";
import { setOpenDialog } from "@/editor/extensions/store";
import { Announcement } from "@/types";
import { ANNOUNCE_COMMAND } from "@/editor/commands";
import { isMimeType } from "@lexical/utils";
import { toAppError, usePix2Text } from "@/queries";

const ACCEPTABLE_IMAGE_TYPES = [
  'image/',
  'image/heic',
  'image/heif',
  'image/gif',
  'image/webp',
];

const OCRDialog: React.FC = () => {
  const [editor] = useLexicalComposerContext();
  const [formData, setFormData] = useState({ value: "" });
  const { mutateAsync: pix2text, isPending: loading } = usePix2Text();

  const updateFormData = async (event: any) => {
    const { name, value } = event.target;
    setFormData({ ...formData, [name]: value });
  };

  const annouunce = useCallback((announcement: Announcement) => {
    editor.dispatchCommand(ANNOUNCE_COMMAND, announcement);
  }, [editor]);

  const ocr = useCallback(async (blob: Blob) => {
    try {
      return await pix2text(blob);
    } catch (error) {
      const { title, subtitle } = toAppError(error);
      annouunce({ message: { title, subtitle } });
    }
  }, [pix2text, annouunce]);

  const updateValue = useCallback(async (blob: Blob) => {
    const latex = await ocr(blob);
    if (!latex) return;
    setFormData(prev => ({ ...prev, value: latex }));
  }, [ocr]);

  const handleFilesChange = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];
    event.target.value = '';
    if (isMimeType(file, ACCEPTABLE_IMAGE_TYPES)) {
      updateValue(file);
    } else {
      annouunce({ message: { title: "Uploading image failed", subtitle: "Unsupported file type" } });
    }
  }, [updateValue, annouunce]);

  const readFromClipboard = useCallback(async () => {
    try {
      window.focus();
      const clipboardItem = await navigator.clipboard.read();
      if (!clipboardItem) {
        throw new Error('Clipboard is empty');
      }
      const data = await clipboardItem[0].getType('image/png').catch(() => {
        throw new Error('Clipboard item is not an image');
      });
      updateValue(data);
    } catch (err: any) {
      annouunce({ message: { title: "Reading image failed", subtitle: err.message } });
    }
  }, [updateValue, annouunce]);

  const closeDialog = () => {
    setOpenDialog(editor, null);
  };

  const handleSubmit = async () => {
    const { value } = formData;
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    editor.dispatchCommand(PASTE_COMMAND, new ClipboardEvent('paste', {
      clipboardData,
    }));
    closeDialog();
  };

  return (
    <Dialog open maxWidth="md" sx={{ '& .MuiDialog-paper': { width: '100%' } }} onClose={closeDialog}>
      <DialogTitle>Image to Text</DialogTitle>
      <DialogContent>
        <Button variant="outlined" sx={{ my: 1, mr: 1 }} startIcon={<UploadFile />} component="label" disabled={loading}>
          Upload Image
          <input type="file" hidden accept="image/*" onChange={handleFilesChange} autoFocus disabled={loading} />
        </Button>
        <Button variant="outlined" sx={{ my: 1 }} startIcon={<ContentPaste />} onClick={readFromClipboard} disabled={loading}>
          Paste from Clipboard
        </Button>
        <TextField margin="normal" size="small" fullWidth multiline id="value" value={formData.value} onChange={updateFormData} label="Result" name="value" disabled={loading} />
        <LinearProgress sx={{ visibility: loading ? 'visible' : 'hidden' }} />
      </DialogContent>
      <DialogActions>
        <Button onClick={closeDialog}>Cancel</Button>
        <Button type='submit' onClick={handleSubmit} disabled={loading}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}

export default OCRDialog;
