import React from "react";
import Quill from "quill";
import FileUploader from "../../../AdminFileUploader";
import AdminDialog from "../../../AdminDialog";
import AdminRadioGroup from "../../../AdminRadioGroup";
import AdminInput from "../../../AdminInput";
import {CloudUploadIcon} from "lucide-react";
import {ENCLOSURE_CATEGORIES_DICT, ENCLOSURE_CATEGORIES} from "@/shared/Constants";
import {
  randomHex,
  resolvePublicBucketUrl,
  urlJoinWithRelative,
} from "@/shared/StringUtils";
import Requests from "@/client/requests";
import {showToast} from "@/client/ToastUtils";
import {Button} from "@/components/ui/button";
import AdminMediaLibraryPicker, {
  mediaLibraryEntryUrl,
} from "@/components/admin/shared/AdminMediaLibraryPicker";
import {
  applyRichEditorMediaEmbedDefaults,
  richEditorMediaEmbedFormat,
} from "@/client/RichEditorMedia";

const UPLOAD_STATUS__START = 1;

function FromUrl({url, onChange, onInsert}: any) {
  let disabled = false;
  if (!url || url.length <= 3) {
    disabled = true;
  }
  return (<form>
    <div>
      <AdminInput
        value={url}
        type="url"
        placeholder="e.g., https://example.com/something.jpg"
        onChange={onChange}
      />
    </div>
    <div className="py-4 flex justify-center">
      <Button type="submit" disabled={disabled} onClick={onInsert}>
        Insert
      </Button>
    </div>
  </form>);
}

function UploadNewFile(
  {uploading, onFileUpload, mediaType, progressText, mediaStorageReady}: any,
) {
  const {fileTypes} = (mediaType === 'image' ? ENCLOSURE_CATEGORIES_DICT[ENCLOSURE_CATEGORIES.IMAGE] :
    ENCLOSURE_CATEGORIES_DICT[ENCLOSURE_CATEGORIES.VIDEO] as any);
  return (<div className="lh-upload-wrapper w-full">
    {!mediaStorageReady && <div className="mb-3 rounded-sm border p-3 text-sm text-helper-color">
      File uploads are unavailable until R2 media storage is enabled. Use
      <strong> From URL</strong> instead.
    </div>}
    <FileUploader
      handleChange={onFileUpload}
      name="audioUploader"
      types={fileTypes}
      disabled={uploading || !mediaStorageReady}
      classes="lh-upload-fileinput"
    >
      <div className="w-full h-24 lh-upload-box p-4 flex items-center justify-center">
        {uploading ? <div className="text-helper-color">
          <div className="font-semibold">Uploading...</div>
          <div className="text-sm">{progressText}</div>
        </div> : <div className="text-brand-light">
          <div className="flex items-center">
            <div className="mr-1"><CloudUploadIcon className="w-8"/></div>
            <div className="font-semibold">Click or drag here to upload {mediaType}</div>
          </div>
          <div className="text-sm">{fileTypes.join(', ')}</div>
        </div>}
      </div>
    </FileUploader>
  </div>);
}

export default class RichEditorMediaDialog extends React.Component<any, any> {
  constructor(props: any) {
    super(props);
    this.insertMedia = this.insertMedia.bind(this);
    this.onFileUpload = this.onFileUpload.bind(this);

    this.state = {
      url: null,
      mode: props.extra?.mediaStorageReady === false ? 'url' : 'upload',

      uploadStatus: null,
      progressText: null,
    };
  }

  onFileUpload(file: any) {
    if (this.props.extra?.mediaStorageReady === false) {
      showToast("Enable R2 media storage before uploading files.", "error");
      return;
    }
    const {mediaType, setIsOpen} = this.props;
    this.setState({uploadStatus: UPLOAD_STATUS__START});
    const {name} = file;
    const extension = name.slice((name.lastIndexOf('.') - 1 >>> 0) + 2);
    let newFilename = `${mediaType}-${randomHex(32)}`;
    if (extension && extension.length > 0) {
      newFilename += `.${extension}`;
    }
    const extra = this.props.extra || {};
    const publicBucketUrl = resolvePublicBucketUrl(
      extra.publicBucketUrl,
      window.location.hostname,
    );
    const folderName = extra.folderName || 'unknown';
    const cdnFilename = `media/rich-editor/${folderName}/${newFilename}`;

    Requests.upload(file, cdnFilename, (percentage: any) => {
      this.setState({progressText: `${Number(percentage * 100.0).toFixed(2)}%`});
    }, (cdnUrl: any) => {
        // updateState(cdnUrl, 0);
      const url = urlJoinWithRelative(publicBucketUrl, cdnUrl);
      this.setState({
        url,
        progressText: 'Done!',
        uploadStatus: null,
      }, () => {
        this.insertMedia();
        setIsOpen(false);
      })
    }, () => {
      this.setState({uploadStatus: null, progressText: null}, () => {
        setIsOpen(false);
        showToast('Failed. Please try again.', 'error');
      });
    }, (error: any) => {
      this.setState({uploadStatus: null, progressText: null}, () => {
        setIsOpen(false);
        if (!error.response) {
          showToast('Network error. Please refresh the page and try again.', 'error');
        } else {
          showToast('Failed. Please try again.', 'error');
        }
      });
    });
  }

  insertMedia() {
    const {quill, quillSelection, mediaType} = this.props;
    if (!quill) {
      return;
    }
    const {url} = this.state;
    if (url) {
      const index = quillSelection ? quillSelection.index : 0;
      quill.insertEmbed(
        index,
        richEditorMediaEmbedFormat(mediaType),
        url,
        Quill.sources.SILENT,
      );
      const [mediaBlot] = quill.getLeaf(index);
      const mediaElement = mediaBlot?.domNode;
      if (mediaElement instanceof HTMLElement) {
        applyRichEditorMediaEmbedDefaults(mediaElement, mediaType);
        quill.update(Quill.sources.SILENT);
      }
      quill.insertText(index + 1, "\n", Quill.sources.USER);
      quill.setSelection(index + 2, 0, Quill.sources.SILENT);
      this.setState({url: null});
    }
  }

  render() {
    const {
      isOpen,
      setIsOpen,
      mediaType,
    } = this.props;
    const {mode, url, uploadStatus, progressText} = this.state;
    const mediaStorageReady = this.props.extra?.mediaStorageReady !== false;
    const uploading = uploadStatus === UPLOAD_STATUS__START;
    return (
      <AdminDialog
        title={`Insert ${mediaType}`}
        open={isOpen}
        onOpenChange={setIsOpen}
      >
        <div className="pt-4 pb-8">
          <AdminRadioGroup
            ariaLabel="Media source"
            name="media-insert"
            className="text-sm font-semibold"
            value={mode}
            options={[
              {
                label: 'Upload a new file',
                value: 'upload',
                disabled: !mediaStorageReady,
              },
              {
                label: 'From library',
                value: 'library',
              },
              {
                label: 'From URL',
                value: 'url',
              },
            ]}
            onValueChange={(value) => {
              this.setState({mode: value});
            }}
          />
        </div>
        <div>
          {mode === 'upload' ?
            <UploadNewFile
              mediaType={mediaType}
              mediaStorageReady={mediaStorageReady}
              uploading={uploading}
              progressText={progressText}
              onFileUpload={this.onFileUpload}
            /> : mode === 'library' ? <AdminMediaLibraryPicker
              kind={mediaType}
              onSelect={(entry: any) => {
                this.setState({
                  url: mediaLibraryEntryUrl(entry, this.props.extra?.publicBucketUrl),
                }, () => {
                  this.insertMedia();
                  setIsOpen(false);
                });
              }}
              publicBucketUrl={this.props.extra?.publicBucketUrl}
            /> : <FromUrl
              url={url}
              onChange={(e: any) => this.setState({url: e.target.value})}
              onInsert={(e: any) => {
                e.preventDefault();
                this.insertMedia();
                setIsOpen(false);
              }}
            />}
        </div>
      </AdminDialog>
    );
  }
}
