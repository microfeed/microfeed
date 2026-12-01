import {encodeSocialCrop} from "@/client/SocialImageCrop";
import React from 'react';
import clsx from 'clsx';
import {cn} from "@/lib/utils";
import Cropper from 'cropperjs';
import 'cropperjs/dist/cropper.min.css';
import Requests from '@/client/requests';
import {
  randomHex,
  resolvePublicBucketUrl,
  urlJoinWithRelative,
} from '@/shared/StringUtils';
import type {ImageMetadataTarget} from "@/types";
import type {MediaLibraryRecord} from "@/shared/MediaLibrary";
import AdminDialog from "../AdminDialog";
import FileUploader from "../AdminFileUploader";
import {
  CloudUploadIcon,
  ExternalLinkIcon,
  ImagesIcon,
  PencilIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react";
import {showToast} from "@/client/ToastUtils";
import MediaStorageUnavailableDialog from "../MediaStorageUnavailableDialog";
import {Button} from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import AdminImagePreviewDialog from "../AdminImagePreviewDialog";
import AdminMediaLibraryPicker from "../AdminMediaLibraryPicker";

const UPLOAD_STATUS__START = 1;

function EmptyImage({fileTypes, socialImage}: any) {
  return (<div className={cn("text-brand-light text-sm flex flex-col justify-center items-center h-full", socialImage && "px-3 text-center")}>
    <div className="mb-2">
      <CloudUploadIcon className="w-8" />
    </div>
    <div className="font-semibold">
      {socialImage ? "Upload social image" : "Click or drag here to upload image"}
    </div>
    <div className="mt-2">
      {socialImage ? `Click or drag · ${fileTypes.join(', ')}` : fileTypes.join(',')}
    </div>
  </div>);
}

function PreviewImage({url}: {url: string}) {
  return (<div className="relative flex h-full w-full justify-center overflow-hidden rounded-md">
    <img
      alt="Uploaded image"
      src={url}
      className="h-full w-full object-cover"
    />
    <div className="absolute right-2 bottom-2 flex size-10 items-center justify-center rounded-lg border bg-background text-foreground shadow-md">
      <PencilIcon aria-hidden="true" className="size-5" />
    </div>
  </div>);
}

function isInvalidImage(): string | null {
  // TODO: implement it -
  // - check if it's image
  // - square size
  // - at least 1400x1400
  // - ...
  // return 'error message'
  return null;
}

export default class AdminImageUploaderApp extends React.Component<any, any> {
  private inputFile: HTMLInputElement | null = null;

  constructor(props: any) {
    super(props);

    this.onFileUploadClick = this.onFileUploadClick.bind(this);
    this.onFileUpload = this.onFileUpload.bind(this);
    this.onFileUploadToR2 = this.onFileUploadToR2.bind(this);
    this.onDeleteImage = this.onDeleteImage.bind(this);
    this.showMediaStorageUnavailable =
      this.showMediaStorageUnavailable.bind(this);

    const webGlobalSettings = props.feed.settings.webGlobalSettings || {};
    const publicBucketUrl = resolvePublicBucketUrl(
      props.publicBucketUrl || webGlobalSettings.publicBucketUrl,
      window.location.hostname,
    );

    this.initState = {
      currentImageUrl: props.currentImageUrl,
      mediaType: props.mediaType || 'channel',
      uploadStatus: null,
      progressText: '0.00%',
      publicBucketUrl,

      showModal: false,
      showDeleteConfirm: false,
      showPreview: false,
      showMediaStorageUnavailable: false,
      showLibrary: false,
      deleting: false,
      previewImageUrl: null,
      cropper: null,
      cdnFilename: null,
      contentType: '',
      imageWidth: 0,
      imageHeight: 0,
    };

    this.state = {
      ...this.initState,
    };
  }

  componentDidMount() {
  }

  componentDidUpdate(previousProps: any) {
    if (
      previousProps.currentImageUrl !== this.props.currentImageUrl &&
      this.props.currentImageUrl !== this.state.currentImageUrl
    ) {
      this.setState({currentImageUrl: this.props.currentImageUrl || null});
    }
    if (
      previousProps.publicBucketUrl !== this.props.publicBucketUrl &&
      this.props.publicBucketUrl !== this.state.publicBucketUrl
    ) {
      this.setState({
        publicBucketUrl: resolvePublicBucketUrl(
          this.props.publicBucketUrl,
          window.location.hostname,
        ),
      });
    }
  }

  componentWillUnmount() {
    if (this.state.previewImageUrl) {
      URL.revokeObjectURL(this.state.previewImageUrl);
    }
    if (this.state.cropper) {
      this.state.cropper.destroy();
    }
  }

  onFileUploadClick(e?: {preventDefault?: () => void}) {
    e?.preventDefault?.();
    if (this.props.mediaStorageReady === false) {
      this.showMediaStorageUnavailable();
      return;
    }
    if (!this.inputFile) {
      return;
    }
    const {uploadStatus} = this.state;
    if (uploadStatus === UPLOAD_STATUS__START) {
      return;
    }

    this.inputFile.click();
  }

  openLibrary() {
    this.setState({showLibrary: true});
  }

  pickFromLibrary(entry: MediaLibraryRecord) {
    // Reuse an existing library image without re-uploading. The stored image
    // URL is the R2 object key (e.g. production/images/xxx.avif), matching
    // the format produced by a fresh upload. Nothing is queued for deletion
    // because the replaced image may still be used by other posts.
    this.props.onImageUploaded(
      entry.object_key,
      entry.content_type || "image/avif",
      undefined,
    );
    this.setState({
      currentImageUrl: entry.object_key,
      showLibrary: false,
    });
  }

  async onDeleteImage() {
    const {currentImageUrl, deleting} = this.state;
    if (!currentImageUrl || deleting) {
      return;
    }
    this.setState({deleting: true});
    try {
      if (!this.props.deferredRemoval) await Requests.deleteImage(
        currentImageUrl,
        this.props.imageMetadataTarget as ImageMetadataTarget | undefined,
      );
      await this.props.onImageDeleted?.();
      this.setState({
        currentImageUrl: null,
        deleting: false,
        showDeleteConfirm: false,
        showPreview: false,
      }, () => showToast('Image deleted.', 'success'));
    } catch (error: any) {
      this.setState({deleting: false}, () => {
        if (!error.response) {
          showToast('Network error. Please refresh the page and try again.', 'error');
        } else {
          showToast('Failed to delete this image. Please try again.', 'error');
        }
      });
    }
  }

  onFileUpload(file: any) {
    if (this.props.mediaStorageReady === false) {
      this.showMediaStorageUnavailable();
      return;
    }
    const {mediaType} = this.state;
    if (!file) {
      return;
    }

    const errorMessage = isInvalidImage();
    if (errorMessage) {
      // TODO: show error message
      return;
    }

    const {name, type} = file;
    const extension = name.slice((name.lastIndexOf(".") - 1 >>> 0) + 2);
    let newFilename = `${mediaType}-${randomHex(32)}`;
    if (extension && extension.length > 0) {
      newFilename += `.${extension}`;
    }
    if (this.state.previewImageUrl) {
      URL.revokeObjectURL(this.state.previewImageUrl);
    }
    const previewUrl = URL.createObjectURL(file);
    this.setState({
      previewImageUrl: previewUrl,
      showModal: true,
      cdnFilename: `images/${newFilename}`,
      contentType: type,
    })
  }

  async onFileUploadToR2() {
    if (this.props.mediaStorageReady === false) {
      this.showMediaStorageUnavailable();
      return;
    }
    const {cropper, cdnFilename, previewImageUrl} = this.state;
    if (!cropper) {
      return;
    }
    this.setState({ uploadStatus: UPLOAD_STATUS__START });
    try {
      const canvas = cropper.getCroppedCanvas(this.props.socialImage
        ? {width: 1200, height: 630, imageSmoothingQuality: "high"} : undefined);
      const blob = this.props.socialImage ? await encodeSocialCrop(canvas)
        : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) {
        showToast('Failed to prepare this image. Please try another file.', 'error');
        this.setState({uploadStatus: null});
        return;
      }
      cropper.disable();

      const filename = this.props.socialImage
        ? cdnFilename.replace(/\.[^.]+$/u, blob.type === "image/png" ? ".png" : ".jpg") : cdnFilename;
      Requests.upload(blob, filename, (percentage: any) => {
        this.setState({
          progressText: `${Number(percentage * 100.0).toFixed(2)}%`,
        });
      }, (cdnUrl: any, uploadBlob?: any) => {
        const replacedImageUrl = this.state.currentImageUrl;
        this.props.onImageUploaded(
          cdnUrl,
          uploadBlob?.type || blob.type || 'image/avif',
          replacedImageUrl,
        );
        cropper.destroy();
        if (previewImageUrl) {
          URL.revokeObjectURL(previewImageUrl);
        }
        this.setState({
          ...this.initState,
          currentImageUrl: cdnUrl,
          publicBucketUrl: resolvePublicBucketUrl(
            this.props.publicBucketUrl || this.state.publicBucketUrl,
            window.location.hostname,
          ),
        });
      }, () => {
        showToast('Failed to upload. Please refresh this page and try again.', 'error', 2000);
        cropper.enable();
        this.setState({uploadStatus: null});
      }, (error: any) => {
        cropper.enable();
        this.setState({uploadStatus: null}, () => {
          if (!error.response) {
            showToast('Network error. Please refresh the page and try again.', 'error');
          } else {
            showToast('Failed. Please try again.', 'error');
          }
        });
      });
    } catch (error) {
      cropper.enable();
      this.setState({uploadStatus: null});
      showToast(error instanceof Error ? error.message : "Could not prepare this image.", "error");
    }
  }

  showMediaStorageUnavailable() {
    this.setState({showMediaStorageUnavailable: true});
  }

  render() {
    const {uploadStatus, currentImageUrl, deleting, progressText, showModal,
      showDeleteConfirm,
      showPreview,
      showMediaStorageUnavailable, showLibrary,
      publicBucketUrl, previewImageUrl,
      imageWidth, imageHeight} = this.state;
    const absoluteImageUrl =  currentImageUrl ? urlJoinWithRelative(publicBucketUrl, currentImageUrl) : null;
    const fileTypes = ['PNG', 'JPG', 'JPEG', 'WEBP', 'AVIF', 'GIF', 'HEIC'];
    const uploading = uploadStatus === UPLOAD_STATUS__START;
    const mediaStorageReady = this.props.mediaStorageReady !== false;
    const {imageSizeNotOkayFunc, imageSizeNotOkayMsgFunc} = this.props;
    const imageSizeClass = this.props.socialImage ? "aspect-[1200/630] w-full" : "lh-upload-image-size";
    const imageSizeNotOkay = imageSizeNotOkayFunc ? imageSizeNotOkayFunc(imageWidth, imageHeight) :
      imageWidth < 1400 || imageHeight < 1400;
    const imageSizeNotOkayMsg = imageSizeNotOkayMsgFunc ? imageSizeNotOkayMsgFunc(imageWidth, imageHeight) :
      `Image too small: ${parseInt(imageWidth)} x ${parseInt(imageHeight)} pixels. ` +
      "If it's for a podcast image, Apple Podcasts requires the image to have 1400 x 1400 to 3000 x 3000 pixels.";
    return (<div className={cn("lh-upload-wrapper", this.props.socialImage && "is-social-image")}>
      {absoluteImageUrl ? <>
        <input
          accept=".png,.jpg,.jpeg"
          className="hidden"
          disabled={uploading || !mediaStorageReady}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) {
              this.onFileUpload(file);
            }
          }}
          ref={(element) => {
            this.inputFile = element;
          }}
          type="file"
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={(
              <button
                aria-label="Manage uploaded image"
                className={cn(imageSizeClass, "relative overflow-hidden rounded-md border-2 border-dashed border-brand-light outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-brand-light focus-visible:ring-offset-2")}
                disabled={uploading || deleting}
                type="button"
              />
            )}
          >
            <PreviewImage url={absoluteImageUrl} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={this.onFileUploadClick}>
              <RefreshCwIcon aria-hidden="true" />
              Replace
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void this.openLibrary()}>
              <ImagesIcon aria-hidden="true" />
              Choose from library
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => this.setState({showPreview: true})}>
              <ExternalLinkIcon aria-hidden="true" />
              Preview
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={deleting}
              onClick={() => this.setState({showDeleteConfirm: true})}
              variant="destructive"
            >
              <Trash2Icon aria-hidden="true" />
              {deleting ? 'Deleting...' : 'Delete'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <AdminImagePreviewDialog
          imageUrl={absoluteImageUrl}
          onOpenChange={(open) => this.setState({showPreview: open})}
          open={showPreview}
        />
        <AlertDialog
          onOpenChange={(open) => {
            if (!deleting) {
              this.setState({showDeleteConfirm: open});
            }
          }}
          open={showDeleteConfirm}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this image?</AlertDialogTitle>
              <AlertDialogDescription>
                {this.props.deferredRemoval ? "Remove this social image override and restore the inherited image when saved."
                  : "This removes the image from this page. Uploaded files still referenced elsewhere are retained."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={deleting}
                onClick={this.onDeleteImage}
                type="button"
                variant="destructive"
              >
                {deleting ? 'Deleting...' : 'Delete image'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </> : <FileUploader
        handleChange={this.onFileUpload}
        name="imageUploader"
        types={fileTypes}
        disabled={uploading || !mediaStorageReady}
        onDisabledClick={!uploading
          ? this.showMediaStorageUnavailable
          : undefined}
        classes="lh-upload-fileinput lh-upload-fileinput-image"
      >
        <div className={cn(imageSizeClass, "lh-upload-box")}>
          <EmptyImage fileTypes={fileTypes} socialImage={this.props.socialImage} />
        </div>
      </FileUploader>}
      {!absoluteImageUrl && <div className="mt-2 flex justify-center">
        <Button
          disabled={uploading}
          onClick={() => void this.openLibrary()}
          size="sm"
          type="button"
          variant="outline"
        >
          <ImagesIcon aria-hidden="true" /> Choose from library
        </Button>
      </div>}
      <MediaStorageUnavailableDialog
        dashboardUrl={this.props.mediaStorage?.dashboardUrl}
        onOpenChange={(open) => this.setState({
          showMediaStorageUnavailable: open,
        })}
        open={showMediaStorageUnavailable}
        state={this.props.mediaStorage?.mediaStorageState}
      />
      <AdminDialog
        title="Crop image"
        open={showModal}
        onOpenChange={(open) => this.setState({showModal: open})}
        closeDisabled={uploading}
      >
        {previewImageUrl && <div>
          <img
            className="w-full"
            src={previewImageUrl}
            onLoad={(e: any) => {
              const {clientWidth, clientHeight} = e.target;
              const size = Math.min(clientWidth, clientHeight);
              const options: any = {
                aspectRatio: this.props.socialImage ? 1200 / 630 : 1.0,
                viewMode: 3,
                cropBoxResizable: true,
                crop: (event: any) => {
                  const {width, height} = event.detail;
                  this.setState({imageWidth: width, imageHeight: height});
                },
                ready: () => {
                  cropper.setCropBoxData({width: size, height: this.props.socialImage ? size * 630 / 1200 : size});
                }
              };
              // if (clientWidth === clientHeight) {
              //   options.minCropBoxHeight = size;
              //   options.minCropBoxWidth = size;
              //   options.cropBoxResizable = false;
              // }
              const cropper = new Cropper(e.target, options);
              this.setState({cropper});
            }}
          />
        </div>}
        <div className="mt-4 flex justify-center">
          <Button
            onClick={this.onFileUploadToR2}
            disabled={uploading || !mediaStorageReady}
          >
            {uploading ? `Uploading... ${progressText}` : 'Upload'}
          </Button>
        </div>
        {imageWidth > 0 && imageHeight > 0 && <div className={clsx("mt-2 text-xs text-center", imageSizeNotOkay ? 'text-red-500' : 'text-green-500')}>
          {imageSizeNotOkay ? <div>{imageSizeNotOkayMsg}</div> :
            <div>Image ok: {parseInt(imageWidth)} x {parseInt(imageHeight)} pixels.</div>}
        </div>}
      </AdminDialog>
      <AdminDialog
        title="Choose from media library"
        open={showLibrary}
        onOpenChange={(open) => this.setState({showLibrary: open})}
      >
        <div className="p-4">
          <AdminMediaLibraryPicker
            kind="image"
            onSelect={(entry: MediaLibraryRecord) => this.pickFromLibrary(entry)}
            publicBucketUrl={publicBucketUrl}
          />
        </div>
      </AdminDialog>
    </div>);
  }
}
