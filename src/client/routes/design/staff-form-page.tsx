import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { FormField, OptionalMark } from '@/components/form-field';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { THAI_MONTHS } from '@/lib/thai-date';
import { DEPARTMENTS, EMPLOYMENT_TYPES, NAME_PREFIXES, STAFF } from './sample-data';

const REQUIRED = {
  code: 'กรอกรหัสบุคลากร',
  name: 'กรอกชื่อและนามสกุล',
  position: 'กรอกตำแหน่งจริง',
} as const;

type RequiredField = keyof typeof REQUIRED;

export function StaffFormPage() {
  const { code } = useParams();
  const person = STAFF.find((staff) => staff.code === code);
  // Longest first, since นาง also begins นางสาว.
  const prefix =
    [...NAME_PREFIXES].reverse().find((word) => person?.name.startsWith(word)) ?? NAME_PREFIXES[0];
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Partial<Record<RequiredField, string>>>({});
  const savedRef = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState<{ name: string } | null>(null);

  // The notice stands above the form, out of sight of the button at its end.
  useEffect(() => {
    savedRef.current?.focus();
  }, [saved]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const missing = (Object.keys(REQUIRED) as RequiredField[]).filter(
      (field) => String(values.get(field) ?? '').trim() === '',
    );

    setErrors(Object.fromEntries(missing.map((field) => [field, REQUIRED[field]])));
    setSaved(missing.length === 0 ? { name: String(values.get('name')) } : null);

    const first = missing[0] && formRef.current?.elements.namedItem(missing[0]);
    if (first instanceof HTMLElement) {
      first.focus();
    }
  };

  return (
    <>
      <PageHeader
        title={person ? 'แก้ไขบุคลากร' : 'เพิ่มบุคลากร'}
        back={{ to: '/design/staff', label: 'บุคลากร' }}
      />
      <form ref={formRef} noValidate onSubmit={handleSubmit} className="max-w-3xl">
        {Object.keys(errors).length > 0 && (
          <Notice tone="error" title="ยังบันทึกบุคลากรไม่ได้">
            กรอกช่องที่มีข้อความสีแดงให้ครบ แล้วบันทึกอีกครั้ง
          </Notice>
        )}
        {saved && <Notice ref={savedRef} tone="success" title={`บันทึก ${saved.name} แล้ว`} />}
        <Card className="space-y-8 p-5 sm:p-7">
          <section className="space-y-6">
            <h2 className="text-card-title">ตัวบุคลากร</h2>
            <FormField
              label="รหัสบุคลากร"
              hint="รหัสที่หน่วยงานกำหนด เจ้าตัวใช้รหัสนี้ขอผูก LINE"
              error={errors.code}
            >
              {(control) => (
                <Input
                  {...control}
                  name="code"
                  defaultValue={person?.code}
                  required
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className="sm:max-w-60"
                />
              )}
            </FormField>
            <div className="grid gap-6 sm:grid-cols-[11rem_minmax(0,1fr)]">
              <FormField label="คำนำหน้า">
                {(control) => (
                  <NativeSelect {...control} name="prefix" defaultValue={prefix}>
                    {NAME_PREFIXES.map((prefix) => (
                      <option key={prefix}>{prefix}</option>
                    ))}
                  </NativeSelect>
                )}
              </FormField>
              <FormField label="ชื่อและนามสกุล" error={errors.name}>
                {(control) => (
                  <Input
                    {...control}
                    name="name"
                    defaultValue={person?.name.slice(prefix.length)}
                    required
                    autoComplete="off"
                  />
                )}
              </FormField>
            </div>
            <fieldset className="min-w-0">
              <legend className="font-medium text-brand-dark">
                วันเกิด
                <OptionalMark />
              </legend>
              <div className="mt-1 flex flex-wrap gap-2 sm:max-w-md">
                <FormField label="วันที่" className="flex-[1_1_4rem]">
                  {(control) => (
                    <Input
                      {...control}
                      name="birthDay"
                      inputMode="numeric"
                      autoComplete="off"
                      className="px-3"
                    />
                  )}
                </FormField>
                <FormField label="เดือน" className="flex-[3_1_8rem]">
                  {(control) => (
                    <NativeSelect
                      {...control}
                      name="birthMonth"
                      defaultValue=""
                      className="[&_select]:pr-9 [&_select]:pl-3"
                    >
                      <option value="">ยังไม่เลือก</option>
                      {THAI_MONTHS.map((month, index) => (
                        <option key={month} value={index + 1}>
                          {month}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </FormField>
                <FormField label="ปี พ.ศ." className="flex-[1_1_5.5rem]">
                  {(control) => (
                    <Input
                      {...control}
                      name="birthYear"
                      inputMode="numeric"
                      autoComplete="off"
                      className="px-3"
                    />
                  )}
                </FormField>
              </div>
            </fieldset>
          </section>
          <section className="space-y-6 border-t pt-8">
            <h2 className="text-card-title">งานและตำแหน่ง</h2>
            <FormField label="กลุ่มงาน">
              {(control) => (
                <NativeSelect
                  {...control}
                  name="department"
                  defaultValue={person ? (person.department ?? '') : DEPARTMENTS[0]}
                >
                  {DEPARTMENTS.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                  <option value="">ไม่สังกัดกลุ่มงาน</option>
                </NativeSelect>
              )}
            </FormField>
            <FormField label="ตำแหน่งจริง" error={errors.position}>
              {(control) => (
                <Input
                  {...control}
                  name="position"
                  defaultValue={person?.position}
                  required
                  autoComplete="off"
                />
              )}
            </FormField>
            <FormField label="ประเภทบุคลากร">
              {(control) => (
                <NativeSelect {...control} name="employmentType" className="sm:max-w-80">
                  {EMPLOYMENT_TYPES.map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
          </section>
          <div className="flex flex-col gap-3 border-t pt-6 sm:flex-row">
            <Button type="submit">บันทึกบุคลากร</Button>
            <Button asChild variant="ghost">
              <Link to="/design/staff">{person ? 'ยกเลิกการแก้ไข' : 'ยกเลิกการเพิ่ม'}</Link>
            </Button>
          </div>
        </Card>
      </form>
    </>
  );
}
